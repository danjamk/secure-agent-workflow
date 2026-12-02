// The Phase 1 view model (W1-2) against the route contract's fixtures (W1-1).
import { describe, expect, it } from "vitest";
import { checkFactory, checkRuns, checkWaiting, type Factory, type Runs, type Waiting } from "../src/api";
import {
  costView,
  duration,
  feedState,
  nextView,
  nowView,
  pauseText,
  reasonText,
  runsView,
  spendView,
  clock,
  utcTitle,
  waitingView,
  type WaitingCard,
} from "../src/view";

type Raw = { waiting: unknown; runs: unknown; factory: unknown };
type State = { waiting: Waiting; runs: Runs; factory: Factory };

const raw = import.meta.glob<Raw>("./fixtures/*.json", { eager: true, import: "default" });

/** A fresh, parsed copy of a fixture, safe to change. */
function fixture(name: string): State {
  const f = raw[`./fixtures/${name}.json`];
  if (!f) throw new Error(`no fixture ${name}`);
  const copy = JSON.parse(JSON.stringify(f)) as Raw;
  return { waiting: checkWaiting(copy.waiting, ""), runs: checkRuns(copy.runs, ""), factory: checkFactory(copy.factory, "") };
}

const at = (iso: string) => Date.parse(iso);
const label = (card: WaitingCard) =>
  card.kind === "blocked" || card.kind === "approval" || card.kind === "failed"
    ? `${card.kind} #${card.item.issue.number}`
    : card.kind;

describe("formatting", () => {
  it("prints local clock times with a zone label, to the minute (the suite runs in America/Chicago)", () => {
    expect(clock("2026-11-24T19:36:52.500Z")).toBe("1:36 PM CST");
    expect(clock("2026-11-25T00:00:00Z")).toBe("6:00 PM CST");
    expect(clock("2026-12-02T14:21:48Z")).toBe("8:21 AM CST");
  });

  it("gives the UTC time for hover and focus", () => {
    expect(utcTitle("2026-12-02T14:21:48Z")).toBe("2026-12-02 14:21 UTC");
  });

  it("prints durations in hours and minutes", () => {
    expect(duration(317)).toBe("5h 17m");
    expect(duration(17)).toBe("17m");
    expect(duration(-3)).toBe("0m");
  });
});

describe("waiting on you", () => {
  it("orders blocked, approval, failed in the working state", () => {
    const { waiting, factory } = fixture("working");
    const view = waitingView(waiting, factory);
    expect(view.cards.map(label)).toEqual(["blocked #48", "approval #47", "failed #46"]);
    expect(view.count).toBe(3);
  });

  it("orders by priority and numbers the cards when the feed ranks its items", () => {
    const { waiting, factory } = fixture("waiting-ranked");
    const view = waitingView(waiting, factory);
    expect(view.cards.map(label)).toEqual(["failed #46", "approval #47", "approval #51", "blocked #48", "blocked #52"]);
    expect(view.cards.map((c) => ("position" in c ? c.position : null))).toEqual([1, 2, 3, 4, 5]);
  });

  it("keeps today's order and no numbers without priority", () => {
    const { waiting, factory } = fixture("waiting-ranked");
    for (const item of waiting.items) delete item.priority;
    const view = waitingView(waiting, factory);
    expect(view.cards.map(label)).toEqual(["blocked #52", "blocked #48", "approval #51", "approval #47", "failed #46"]);
    expect(view.cards.every((c) => !("position" in c))).toBe(true);
  });

  it("orders by kind before age, and oldest first within each kind", () => {
    const { waiting, factory } = fixture("working");
    const [blocked, approval, failed] = waiting.items;
    const item = (base: typeof blocked, number: number, since: string) => ({
      ...base!,
      since,
      issue: { ...base!.issue, number },
    });
    waiting.items = [
      item(failed, 1, "2026-11-24T10:00:00Z"),
      item(approval, 2, "2026-11-24T14:00:00Z"),
      item(blocked, 3, "2026-11-24T14:10:00Z"),
      item(approval, 4, "2026-11-24T09:00:00Z"),
      item(blocked, 5, "2026-11-24T12:00:00Z"),
      item(failed, 6, "2026-11-24T08:00:00Z"),
    ];
    expect(waitingView(waiting, factory).cards.map(label)).toEqual([
      "blocked #5",
      "blocked #3",
      "approval #4",
      "approval #2",
      "failed #6",
      "failed #1",
    ]);
  });

  it("is empty in the healthy state, with the merged count for the empty line", () => {
    const { waiting, factory } = fixture("healthy");
    const view = waitingView(waiting, factory);
    expect(view.cards).toEqual([]);
    expect(view.count).toBe(0);
    expect(view.mergedToday).toBe(factory.mergedToday);
  });

  it("adds a queue-paused item first when spend is paused with issues behind it", () => {
    const { waiting, factory } = fixture("paused-spend");
    factory.pause = null;
    const view = waitingView(waiting, factory);
    expect(view.cards[0]).toEqual({
      kind: "queue-paused",
      since: null,
      queued: 2,
      resetsAt: "2026-11-25T00:00:00Z",
    });
    expect(view.count).toBe(waiting.items.length + 1);
  });

  it("adds no queue-paused item when nothing is queued behind the limit", () => {
    const { waiting, factory } = fixture("paused-spend");
    factory.pause = null;
    factory.queuedBehindSpend = 0;
    expect(waitingView(waiting, factory).cards.map((c) => c.kind)).not.toContain("queue-paused");
  });

  it("adds no queue-paused item when spend isn't paused", () => {
    const { waiting, factory } = fixture("working");
    factory.queuedBehindSpend = 2;
    expect(waitingView(waiting, factory).cards.map((c) => c.kind)).not.toContain("queue-paused");
  });

  it("replaces the queue-paused item with the pause for spend", () => {
    const { waiting, factory } = fixture("paused-spend");
    const view = waitingView(waiting, factory);
    expect(view.cards.map((c) => c.kind)).not.toContain("queue-paused");
    expect(view.cards[0]).toEqual({
      kind: "paused",
      reason: "spend",
      since: "2026-11-24T19:37:00Z",
      until: "2026-11-25T00:00:00Z",
      note: null,
      by: null,
      queued: 2,
    });
    expect(view.cards.filter((c) => c.kind === "paused")).toHaveLength(1);
  });

  it("names the operator's reason, since when and the note", () => {
    const { waiting, factory } = fixture("paused-operator");
    const view = waitingView(waiting, factory);
    expect(view.cards[0]).toEqual({
      kind: "paused",
      reason: "operator",
      since: "2026-11-24T14:05:00Z",
      until: null,
      note: "Rotating the agent token",
      by: "danjamk",
      queued: factory.queued,
    });
  });

  it("shows a pause for the usage limit too", () => {
    const { waiting, factory } = fixture("working");
    factory.pause = { reason: "usage_limit", since: "2026-11-24T14:00:00Z", until: "2026-11-24T17:00:00Z", note: null, by: null };
    const view = waitingView(waiting, factory);
    expect(view.cards.map(label)).toEqual(["paused", "blocked #48", "approval #47", "failed #46"]);
  });
});

describe("runs", () => {
  it("lists newest first by start time", () => {
    const { runs } = fixture("working");
    runs.runs.reverse(); // #48 now comes before #42, which started at the same time
    expect(runsView(runs).map((r) => r.issue.number)).toEqual([50, 48, 42, 47, 46, 41, 40]);
  });

  it("keeps the feed's order for runs that started together", () => {
    const { runs } = fixture("working");
    const order = runsView(runs).map((r) => r.issue.number);
    expect(order.indexOf(42)).toBeLessThan(order.indexOf(48));
  });

  it("doesn't change the response", () => {
    const { runs } = fixture("working");
    const before = runs.runs.map((r) => r.id);
    runsView({ ...runs, runs: [...runs.runs].reverse() });
    expect(runs.runs.map((r) => r.id)).toEqual(before);
  });
});

describe("spend today", () => {
  it("forecasts $103 and a pause at 1:36 PM CST, 5h 17m left, in the working state", () => {
    const { factory } = fixture("working");
    const view = spendView(factory, at(factory.generatedAt));
    expect(view.burnUsdPerHour).toBe(6.4);
    expect(Math.round(view.forecastUsd!)).toBe(103);
    expect(view.runway).toMatchObject({ kind: "pauses", minutesLeft: 317 });
    expect(view.runway.kind === "pauses" && clock(view.runway.at)).toBe("1:36 PM CST");
    expect(view.runwayLine).toBe("pauses 1:36 PM CST · 5h 17m");
    expect(view.zone).toBe("safe");
    expect(view.cautionUsd).toBe(60);
  });

  it("takes the burn rate from the last full hour, not the hour under way", () => {
    const { factory } = fixture("working");
    // At 14:20 the 14:00 hour holds $2.13 so far; the rate is the 13:00 hour's.
    factory.spend.hourly = factory.spend.hourly!.map((h) => (h.hour === "2026-11-24T14:00:00Z" ? { ...h, usd: 50 } : h));
    expect(spendView(factory, at(factory.generatedAt)).burnUsdPerHour).toBe(6.4);
  });

  it("forecasts to the UTC reset, not to local midnight", () => {
    const { factory } = fixture("working");
    // 9h 40m from 14:20 to the 00:00 UTC reset, at $6.40 an hour.
    expect(spendView(factory, at(factory.generatedAt)).forecastUsd).toBeCloseTo(41.2 + 6.4 * (9 + 40 / 60), 6);
    // A reset at another time moves the forecast with it.
    factory.spend.resetsAt = "2026-11-24T20:20:00Z";
    expect(spendView(factory, at(factory.generatedAt)).forecastUsd).toBeCloseTo(41.2 + 6.4 * 6, 6);
  });

  it("counts down the time left from now, against the same pause time", () => {
    const { factory } = fixture("working");
    const view = spendView(factory, at("2026-11-24T15:20:00Z"));
    expect(view.runwayLine).toBe("pauses 1:36 PM CST · 4h 17m");
  });

  it("reads within limit today when the forecast stays under the limit", () => {
    const { factory } = fixture("working");
    factory.spend.hourly = factory.spend.hourly!.map((h) => (h.hour === "2026-11-24T13:00:00Z" ? { ...h, usd: 3 } : h));
    const view = spendView(factory, at(factory.generatedAt));
    expect(view.forecastUsd).toBeCloseTo(41.2 + 29, 6);
    expect(view.runway).toEqual({ kind: "within" });
    expect(view.runwayLine).toBe("within limit today");
  });

  it("reads within limit today when the forecast lands exactly on the limit", () => {
    const { factory } = fixture("working");
    factory.spend.todayUsd = 75 - 6 * (9 + 40 / 60);
    factory.spend.hourly = factory.spend.hourly!.map((h) => (h.hour === "2026-11-24T13:00:00Z" ? { ...h, usd: 6 } : h));
    expect(spendView(factory, at(factory.generatedAt)).runway.kind).toBe("within");
  });

  it("treats a missing hour inside today as no spend", () => {
    const { factory } = fixture("working");
    factory.spend.hourly = factory.spend.hourly!.filter((h) => h.hour !== "2026-11-24T13:00:00Z");
    const view = spendView(factory, at(factory.generatedAt));
    expect(view.burnUsdPerHour).toBe(0);
    expect(view.forecastUsd).toBe(41.2);
    expect(view.runwayLine).toBe("within limit today");
  });

  it("has no burn rate before the first full hour of the UTC day", () => {
    const { factory } = fixture("working");
    factory.generatedAt = "2026-11-24T00:40:00Z";
    factory.spend.todayUsd = 1;
    factory.spend.hourly = [{ hour: "2026-11-24T00:00:00Z", usd: 1 }];
    const view = spendView(factory, at(factory.generatedAt));
    expect(view.burnUsdPerHour).toBeNull();
    expect(view.forecastUsd).toBeNull();
    expect(view.runway).toEqual({ kind: "unknown" });
  });

  it("has no burn rate without an hourly series", () => {
    const { factory } = fixture("working");
    factory.spend.hourly = null;
    expect(spendView(factory, at(factory.generatedAt)).runway).toEqual({ kind: "unknown" });
  });

  it("shows caution from 80% of the limit", () => {
    const { factory } = fixture("working");
    factory.spend.todayUsd = 59.99;
    expect(spendView(factory, at(factory.generatedAt)).zone).toBe("safe");
    factory.spend.todayUsd = 60;
    expect(spendView(factory, at(factory.generatedAt)).zone).toBe("caution");
    factory.spend.todayUsd = 75;
    expect(spendView(factory, at(factory.generatedAt)).zone).toBe("limit");
  });

  it("reads paused · resets 6:00 PM CST when paused for spend", () => {
    const { factory } = fixture("paused-spend");
    const view = spendView(factory, at(factory.generatedAt));
    expect(view.zone).toBe("limit");
    expect(view.runway).toEqual({ kind: "paused", resetsAt: "2026-11-25T00:00:00Z" });
    expect(view.runwayLine).toBe("paused · resets 6:00 PM CST");
  });

  it("pauses now when spend has reached the limit before the coordinator says so", () => {
    const { factory } = fixture("paused-spend");
    factory.spend.paused = false;
    const view = spendView(factory, at(factory.generatedAt));
    expect(view.runwayLine).toBe("pauses 1:40 PM CST · 0m");
  });

  it("keeps only today's hours for the Runway face", () => {
    const { factory } = fixture("working");
    factory.spend.hourly = [{ hour: "2026-11-23T23:00:00Z", usd: 9 }, ...factory.spend.hourly!];
    expect(spendView(factory, at(factory.generatedAt)).hourly.map((h) => h.hour)).not.toContain("2026-11-23T23:00:00Z");
  });
});

describe("cost by run today", () => {
  for (const name of ["working", "healthy", "paused-spend", "paused-operator", "stopping", "stopped"]) {
    it(`adds up to the day's spend in ${name}`, () => {
      const { runs, factory } = fixture(name);
      const view = costView(runs, factory);
      expect(view.mismatch).toBe(false);
      expect(view.runsTotalUsd).toBeCloseTo(factory.spend.todayUsd, 2);
    });
  }

  it("lists the top four, then how many more and their total", () => {
    const { runs, factory } = fixture("working");
    const view = costView(runs, factory);
    expect(view.top.map((r) => r.costUsd)).toEqual([9.06, 7.18, 6.71, 5.92]);
    expect(view.more.count).toBe(3);
    expect(view.more.usd).toBeCloseTo(5.12 + 4.84 + 2.37, 2);
  });

  it("allows one cent of difference", () => {
    const { runs, factory } = fixture("working");
    factory.spend.todayUsd = 41.21;
    expect(costView(runs, factory).mismatch).toBe(false);
    factory.spend.todayUsd = 41.19;
    expect(costView(runs, factory).mismatch).toBe(false);
  });

  it("flags a difference of more than a cent and returns both totals", () => {
    const { runs, factory } = fixture("working");
    factory.spend.todayUsd = 41.22;
    const view = costView(runs, factory);
    expect(view.mismatch).toBe(true);
    expect(view.runsTotalUsd).toBe(41.2);
    expect(view.todayUsd).toBe(41.22);
  });

  it("sums fractions of a cent before rounding", () => {
    const { runs, factory } = fixture("working");
    // Six runs at $1.004 make $6.024. Rounding each first would give $6.00.
    runs.runs = runs.runs.slice(0, 6).map((run) => ({ ...run, costUsd: 1.004 }));
    factory.spend.todayUsd = 6.02;
    const view = costView(runs, factory);
    expect(view.mismatch).toBe(false);
    expect(view.runsTotalUsd).toBe(6.02);
    expect(view.more.count).toBe(2);
    expect(view.more.usd).toBe(2.01);
  });

  it("leaves out runs that started before the UTC day", () => {
    const { runs, factory } = fixture("working");
    runs.runs[runs.runs.length - 1]!.startedAt = "2026-11-23T23:50:00Z";
    const view = costView(runs, factory);
    expect(view.runs).toHaveLength(6);
    expect(view.runsTotalUsd).toBeCloseTo(41.2 - 5.12, 2);
    expect(view.mismatch).toBe(true);
  });

  it("skips runs without a cost", () => {
    const { runs, factory } = fixture("working");
    runs.runs.push({ ...runs.runs[0]!, id: "queued-run", costUsd: null });
    expect(costView(runs, factory).runs).toHaveLength(7);
  });
});

describe("feed state", () => {
  const t0 = at("2026-11-24T14:20:00Z");
  const generatedAt = ["2026-11-24T14:20:00Z", "2026-11-24T14:20:00Z", "2026-11-24T14:20:00Z"];

  it("connects before the first fetch, and is lost after 30 seconds without one", () => {
    expect(feedState({ now: t0 + 29_999, startedAt: t0, lastSuccessAt: null, generatedAt: [] })).toEqual({
      state: "connecting",
    });
    expect(feedState({ now: t0 + 30_000, startedAt: t0, lastSuccessAt: null, generatedAt: [] })).toEqual({
      state: "lost",
      why: "fetch",
      lastFreshAt: null,
      sinceMs: null,
    });
  });

  it("is live until 30 seconds pass without a successful fetch", () => {
    const input = { startedAt: t0, lastSuccessAt: t0, generatedAt };
    expect(feedState({ ...input, now: t0 + 29_999 })).toEqual({ state: "live", lastFreshAt: t0 });
    expect(feedState({ ...input, now: t0 + 30_000 })).toEqual({
      state: "lost",
      why: "fetch",
      lastFreshAt: t0,
      sinceMs: 30_000,
    });
  });

  it("is lost when generatedAt is more than 3 minutes old, though fetches succeed", () => {
    // A stopped dispatcher on the snapshot feed: the files stay, the fetches work.
    const now = t0 + 3 * 60_000;
    expect(feedState({ now, startedAt: t0, lastSuccessAt: now, generatedAt }).state).toBe("live");
    expect(feedState({ now: now + 1, startedAt: t0, lastSuccessAt: now + 1, generatedAt })).toEqual({
      state: "lost",
      why: "stale",
      lastFreshAt: t0,
      sinceMs: 3 * 60_000 + 1,
    });
  });

  it("goes by the oldest route's generatedAt", () => {
    const now = t0 + 60_000;
    const mixed = ["2026-11-24T14:21:00Z", "2026-11-24T14:16:00Z", "2026-11-24T14:21:00Z"];
    expect(feedState({ now, startedAt: t0, lastSuccessAt: now, generatedAt: mixed })).toMatchObject({
      state: "lost",
      why: "stale",
      sinceMs: 5 * 60_000,
    });
  });

  it("counts the time since the data was generated when fetches stop", () => {
    const fetched = t0 + 10_000;
    expect(feedState({ now: fetched + 45_000, startedAt: t0, lastSuccessAt: fetched, generatedAt })).toEqual({
      state: "lost",
      why: "fetch",
      lastFreshAt: t0,
      sinceMs: 55_000,
    });
  });
});

describe("now", () => {
  it("lists running runs, longest-running first", () => {
    const { runs, factory } = fixture("working");
    expect(nowView(runs, factory).running.map((r) => r.issue.number)).toEqual([42, 50]);
  });

  it("gives the single-source pause, unnamed", () => {
    const { runs, factory } = fixture("paused-operator");
    const view = nowView(runs, factory);
    expect(view.pauses).toEqual([{ source: null, pause: factory.pause }]);
  });

  it("names each paused source on a combined feed", () => {
    const { runs, factory } = fixture("combined-paused-source");
    const view = nowView(runs, factory);
    expect(view.running).toEqual([]);
    expect(view.pauses.map((p) => p.source)).toEqual(["source-c"]);
  });

  it("has no pause note while dispatching", () => {
    const { runs, factory } = fixture("combined-running");
    expect(nowView(runs, factory).pauses).toEqual([]);
  });

  it("puts a pause in words", () => {
    expect(pauseText({ reason: "spend", since: "2026-11-24T19:37:00Z", until: null, note: null, by: null })).toBe("paused for spend");
    expect(pauseText({ reason: "usage_limit", since: "2026-11-24T19:37:00Z", until: null, note: null, by: null })).toBe("paused at the usage limit");
    expect(pauseText({ reason: "operator", since: "2026-11-24T19:37:00Z", until: null, note: null, by: null })).toBe("paused by the operator");
    expect(pauseText({ reason: "operator", since: "2026-11-24T19:37:00Z", until: null, note: "Rotating", by: "danjamk" })).toBe(
      "paused by @danjamk: Rotating",
    );
  });
});

describe("next", () => {
  it("puts each kind of wait reason in plain words", () => {
    expect(reasonText({ kind: "blocker", detail: "#158 not merged" })).toBe("waiting for #158");
    expect(reasonText({ kind: "area_lock", detail: "area:provision held by #158" })).toBe("area:provision held by #158");
    expect(reasonText({ kind: "slot", detail: "3 of 3 slots used" })).toBe("no free run slot");
    expect(reasonText({ kind: "spend", detail: "daily limit of $75 reached" })).toBe("daily spend cap");
    expect(reasonText({ kind: "paused", detail: "paused by @danjamk" })).toBe("queue paused");
    expect(reasonText({ kind: "other", detail: "needs a human" })).toBe("needs a human");
  });

  it("falls back to the feed's detail when it names no issue or area", () => {
    expect(reasonText({ kind: "blocker", detail: "a dependency is open" })).toBe("a dependency is open");
    expect(reasonText({ kind: "area_lock", detail: "the area is locked" })).toBe("the area is locked");
  });

  it("keeps the queue's order and counts the reasons after the first", () => {
    const { runs, waiting, factory } = fixture("combined-running");
    const next = nextView(runs, waiting, factory);
    expect(next.map((n) => n.item.issue.number)).toEqual([43, 44, 51, 52, 53, 54]);
    expect(next.map((n) => [n.reason, n.more])).toEqual([
      ["waiting for #42", 1],
      ["area:orchestrator held by #42", 1],
      ["no free run slot", 0],
      ["daily spend cap", 0],
      ["queue paused", 0],
      ["waiting on the vendor sandbox", 0],
    ]);
  });

  it("takes the source from the entry, else from a run in the same repo, else none", () => {
    const { runs, waiting, factory } = fixture("combined-running");
    const [first] = factory.queue;
    delete first!.source;
    expect(nextView(runs, waiting, factory)[0]!.source).toBe("factory");
    factory.queue = [{ ...first!, repo: "unknown-repo" }];
    expect(nextView(runs, waiting, factory)[0]!.source).toBeNull();
    expect(nextView(fixture("working").runs, waiting, fixture("working").factory)[0]!.source).toBeNull();
  });

  it("is empty for an empty queue", () => {
    const { runs, waiting, factory } = fixture("idle-empty-queue");
    expect(nextView(runs, waiting, factory)).toEqual([]);
  });

  it("gives no reason when the feed gives none", () => {
    const { runs, waiting, factory } = fixture("working");
    factory.queue[0]!.reasons = [];
    expect(nextView(runs, waiting, factory)[0]).toMatchObject({ reason: null, more: 0 });
  });
});
