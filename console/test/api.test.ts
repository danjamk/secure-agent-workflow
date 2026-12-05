// The typed data client against the route contract's fixtures (W1-1).
import { describe, expect, it } from "vitest";
import {
  ApiError,
  checkFactory,
  checkRuns,
  checkWaiting,
  getFactory,
  getRuns,
  getWaiting,
  stopRun,
  type Fetch,
} from "../src/api";

type Fixture = { waiting: unknown; runs: unknown; factory: unknown; stop?: unknown };

const fixtures = Object.fromEntries(
  Object.entries(import.meta.glob<Fixture>("./fixtures/*.json", { eager: true, import: "default" })).map(([path, f]) => [
    path.replace(/^.*\/|\.json$/g, ""),
    f,
  ]),
);

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** A fetch that answers every request with one body, and records the requests. */
function serve(body: unknown, init: ResponseInit = {}) {
  const requests: Array<{ url: string; init?: RequestInit }> = [];
  const fetchFn: Fetch = async (url, requestInit) => {
    requests.push({ url, init: requestInit });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), init);
  };
  return { fetchFn, requests };
}

async function apiError(promise: Promise<unknown>): Promise<ApiError> {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
}

describe("the fixtures", () => {
  it("has each state the wave tests against", () => {
    expect(Object.keys(fixtures).sort()).toEqual([
      "combined-paused-source",
      "combined-running",
      "combined-two-sources",
      "controls-single-source",
      "healthy",
      "idle-empty-queue",
      "paused-operator",
      "paused-spend",
      "stopped",
      "stopping",
      "usage-by-source",
      "usage-none",
      "usage-paused",
      "usage-session-hit",
      "waiting-ranked",
      "working",
    ]);
  });

  for (const [name, fixture] of Object.entries(fixtures)) {
    it(`parses ${name} whole, with nothing dropped`, () => {
      expect(checkWaiting(fixture.waiting, "")).toEqual(fixture.waiting);
      expect(checkRuns(fixture.runs, "")).toEqual(fixture.runs);
      expect(checkFactory(fixture.factory, "")).toEqual(fixture.factory);
    });

    it(`keeps ${name}'s run costs equal to the day's spend`, () => {
      const runs = checkRuns(fixture.runs, "").runs;
      const factory = checkFactory(fixture.factory, "");
      const total = runs.reduce((sum, run) => sum + (run.costUsd ?? 0), 0);
      expect(total).toBeCloseTo(factory.spend.todayUsd, 2);
    });
  }

  it("follows spec 0002's example data in the working state", () => {
    const f = fixtures.working!;
    const waiting = checkWaiting(f.waiting, "");
    const runs = checkRuns(f.runs, "");
    const factory = checkFactory(f.factory, "");
    expect(waiting.items.map((i) => [i.issue.number, i.kind])).toEqual([
      [48, "blocked"],
      [47, "approval"],
      [46, "failed"],
    ]);
    const states = Object.fromEntries(runs.runs.map((r) => [r.issue.number, r.state]));
    expect(states).toEqual({
      40: "merged",
      41: "merged",
      42: "running",
      50: "running",
      46: "failed",
      47: "in review",
      48: "blocked",
    });
    expect(runs.runs.find((r) => r.issue.number === 50)?.escalated).toBe(true);
    expect(factory.generatedAt).toBe("2026-11-24T14:20:00Z");
    expect(factory.spend).toMatchObject({ todayUsd: 41.2, limitUsd: 75, paused: false });
    expect(factory.spend.hourly?.find((h) => h.hour === "2026-11-24T13:00:00Z")?.usd).toBe(6.4);
    expect(factory.slots).toEqual({ used: 2, cap: 3 });
    expect(factory.stopAvailable).toBe(true);
  });

  it("is a snapshot feed paused by the operator, with no Stop", () => {
    const factory = checkFactory(fixtures["paused-operator"]!.factory, "");
    expect(factory.stopAvailable).toBe(false);
    expect(factory.pause).toMatchObject({ reason: "operator", until: null });
    expect(factory.pause?.note).toBeTruthy();
    expect(factory.queue.length).toBeGreaterThan(0);
    expect(factory.queue.every((q) => q.reasons.length > 0)).toBe(true);
  });

  it("is paused for spend with the queue behind it", () => {
    const factory = checkFactory(fixtures["paused-spend"]!.factory, "");
    expect(factory.spend.paused).toBe(true);
    expect(factory.pause?.reason).toBe("spend");
    expect(factory.queuedBehindSpend).toBeGreaterThan(0);
  });

  it("shows a run stopping, then stopped", () => {
    const steps = (name: string) => {
      const run = checkRuns(fixtures[name]!.runs, "").runs.find((r) => r.stoppedBy !== null);
      return [run?.state, run?.stopSteps.map((s) => s.step)];
    };
    expect(steps("stopping")).toEqual(["running", ["requested", "token_revoked"]]);
    expect(steps("stopped")).toEqual(["stopped", ["requested", "token_revoked", "sandbox_torn_down"]]);
  });
});

describe("the data client", () => {
  const working = fixtures.working!;

  it("reads each route relative to the page, whatever the Content-Type", async () => {
    const plain = { headers: { "Content-Type": "text/plain; charset=utf-8" } };
    const w = serve(working.waiting, plain);
    expect(await getWaiting(w.fetchFn)).toEqual(working.waiting);
    const r = serve(working.runs, plain);
    expect(await getRuns("2026-11-23T14:20:00Z", r.fetchFn)).toEqual(working.runs);
    const f = serve(working.factory, plain);
    expect(await getFactory(f.fetchFn)).toEqual(working.factory);
    expect([...w.requests, ...r.requests, ...f.requests].map((q) => q.url)).toEqual([
      "api/waiting",
      "api/runs?since=2026-11-23T14%3A20%3A00Z",
      "api/factory",
    ]);
  });

  it("posts an empty JSON body to the stop route, relative to the page", async () => {
    const { fetchFn, requests } = serve(fixtures.stopping!.stop, { status: 202 });
    expect(await stopRun("secure-agent-workflow", 42, fetchFn)).toEqual(fixtures.stopping!.stop);
    expect(requests[0]?.url).toBe("api/runs/secure-agent-workflow/42/stop");
    expect(requests[0]?.init?.method).toBe("POST");
    expect(requests[0]?.init?.body).toBe("{}");
    expect(new Headers(requests[0]?.init?.headers).get("Content-Type")).toBe("application/json");
  });

  it("throws on a response missing a required field, naming it", async () => {
    const body = clone(working.factory) as { spend: Record<string, unknown> };
    delete body.spend.todayUsd;
    const error = await apiError(getFactory(serve(body).fetchFn));
    expect(error.kind).toBe("shape");
    expect(error.path).toBe("spend.todayUsd");
  });

  it("throws rather than return part of a list", async () => {
    const body = clone(working.runs) as { runs: Array<Record<string, unknown>> };
    body.runs[3]!.state = "exploded";
    const error = await apiError(getRuns(undefined, serve(body).fetchFn));
    expect(error).toMatchObject({ kind: "shape", path: "runs[3].state" });
  });

  it("throws on a wrong type, a bad time or a null where none is allowed", async () => {
    const cases: Array<[(b: Record<string, any>) => void, string]> = [
      [(b) => (b.items[0].issue.number = "48"), "items[0].issue.number"],
      [(b) => (b.generatedAt = "yesterday"), "generatedAt"],
      [(b) => (b.operator = null), "operator"],
      [(b) => (b.items = {}), "items"],
    ];
    for (const [change, path] of cases) {
      const body = clone(working.waiting) as Record<string, any>;
      change(body);
      expect(await apiError(getWaiting(serve(body).fetchFn))).toMatchObject({ kind: "shape", path });
    }
  });

  it("throws on a body that isn't JSON, an unexpected status or no answer", async () => {
    expect(await apiError(getWaiting(serve("<html>").fetchFn))).toMatchObject({ kind: "json" });
    expect(await apiError(getWaiting(serve(working.waiting, { status: 403 }).fetchFn))).toMatchObject({
      kind: "status",
      status: 403,
    });
    expect(await apiError(stopRun("app", 7, serve(fixtures.stopping!.stop).fetchFn))).toMatchObject({
      kind: "status",
      status: 200,
    });
    const offline: Fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    expect(await apiError(getFactory(offline))).toMatchObject({ kind: "network" });
  });

  it("accepts a combined feed's source tags and summaries", async () => {
    const body = clone(working.factory) as Record<string, any>;
    const summary = {
      source: "factory",
      host: "devbox",
      generatedAt: body.generatedAt,
      stale: false,
      pause: null,
      spend: { todayUsd: 41.2, limitUsd: 75, paused: false, resetsAt: body.spend.resetsAt },
      slots: { used: 2, cap: 3 },
      queued: 2,
      controls: { pause: true, resume: true },
    };
    body.sources = [summary];
    expect((await getFactory(serve(body).fetchFn)).sources).toEqual([summary]);
    const runs = clone(working.runs) as Record<string, any>;
    runs.runs[0].source = "factory";
    expect((await getRuns(undefined, serve(runs).fetchFn)).runs[0]?.source).toBe("factory");
  });

  it("accepts `controls.check`, and a feed without it", async () => {
    const withCheck = clone(working.factory) as Record<string, any>;
    withCheck.controls = { pause: true, resume: true, check: true };
    expect((await getFactory(serve(withCheck).fetchFn)).controls).toEqual({ pause: true, resume: true, check: true });
    const older = clone(working.factory) as Record<string, any>;
    older.controls = { pause: true, resume: true };
    expect((await getFactory(serve(older).fetchFn)).controls).toEqual({ pause: true, resume: true });
    const bad = clone(working.factory) as Record<string, any>;
    bad.controls = { pause: true, resume: true, check: "yes" };
    expect(await apiError(getFactory(serve(bad).fetchFn))).toMatchObject({ kind: "shape", path: "controls.check" });
  });
});
