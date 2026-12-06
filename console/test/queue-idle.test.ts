// @vitest-environment happy-dom
// The queue panel behind the Queued count and the idle line (issue #204).
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkFactory, checkRuns, checkWaiting, type Fetch } from "../src/api";
import { renderDesktop, startApp, type Snapshot } from "../src/app";
import { idleLines, chipViews } from "../src/cockpit";
import { feedState, holdText, idleLine } from "../src/view";

type Json = Record<string, any>;
const raw = import.meta.glob<Json>("./fixtures/*.json", { eager: true, import: "default" });
const START = Date.parse("2026-11-24T14:20:00Z");
const copy = (name: string): Json => JSON.parse(JSON.stringify(raw[`./fixtures/${name}.json`]));

function data(name: string, mutate: (d: Json) => void = () => undefined): Json {
  const d = copy(name);
  mutate(d);
  return d;
}
const snap = (d: Json): Snapshot => ({ waiting: checkWaiting(d.waiting, ""), runs: checkRuns(d.runs, ""), factory: checkFactory(d.factory, "") });
const part = (root: Element, name: string) => root.querySelector<HTMLElement>(`[data-part="${name}"]`);
const all = (root: Element, name: string) => [...root.querySelectorAll<HTMLElement>(`[data-part="${name}"]`)];
const text = (n: Element | null) => (n?.textContent ?? "").replace(/\s+/g, " ").trim();

function media(): MediaQueryList {
  return { matches: false, addEventListener() {}, removeEventListener() {} } as unknown as MediaQueryList;
}
async function boot(d: Json) {
  vi.useFakeTimers({ now: START });
  const fetch: Fetch = async (url) => {
    const body = JSON.parse(JSON.stringify(d[url.replace(/^api\//, "").replace(/\?.*$/, "")])) as Json;
    body.generatedAt = new Date(Date.now()).toISOString();
    return new Response(JSON.stringify(body), { status: 200 });
  };
  const root = document.createElement("div");
  document.body.appendChild(root);
  const app = startApp({ root, fetch, matchMedia: () => media() });
  await vi.advanceTimersByTimeAsync(0);
  return { root, app };
}
afterEach(() => {
  vi.useRealTimers();
  try {
    window.localStorage.clear();
  } catch {
    // No storage here: nothing was saved.
  }
  document.body.replaceChildren();
});

const withIdle = (d: Json) => {
  const [first, second, third] = d.factory.sources;
  first.idle = { reason: "waiting_on_review", detail: "#270's review" };
  second.idle = { reason: "no_ready_work", detail: "" };
  third.idle = { reason: "waiting_on_review", detail: "#9" };
  third.dormant = true;
};

describe("hold wording", () => {
  it("puts each hold in plain words", () => {
    expect(holdText({ kind: "blocker", detail: "#270 not merged" })).toBe("blocked by #270");
    expect(holdText({ kind: "area_lock", detail: "area:dispatch held by #158" })).toBe("area lock: dispatch");
    expect(holdText({ kind: "slot", detail: "no free run slot" })).toBe("waiting for a slot");
    expect(holdText({ kind: "other", detail: "next milestone" })).toBe("next milestone");
  });
});

describe("the queue panel", () => {
  it("opens from the Queued count with every item and its holds, grouped by source", async () => {
    const { root, app } = await boot(copy("phase2-full"));
    expect(part(root, "queue-panel")).toBeNull();
    part(root, "count-queued")!.click();
    const panel = part(root, "queue-panel")!;
    expect(panel.getAttribute("role")).toBe("dialog");
    expect(all(panel, "queue-source").map(text)).toEqual(["factory · 2", "source-b · 2", "source-c · 2"]);
    const first = panel.querySelector('[data-queued="secure-agent-workflow#43"]')!;
    expect(text(first)).toContain("Gate dispatch on the run profile");
    expect(text(first)).toContain("blocked by #42 · waiting for a slot");
    expect(text(panel.querySelector('[data-queued="secure-agent-workflow#44"]'))).toContain("area lock: orchestrator · blocked by #43");
    expect(panel.querySelectorAll("[data-queued]").length).toBe(6);
    app.stop();
  });

  it("links only to GitHub, and shows plain text for any other URL", async () => {
    const d = data("phase2-full", (x) => {
      x.factory.queue[0].issue.url = "javascript:alert(1)";
    });
    const { root, app } = await boot(d);
    part(root, "count-queued")!.click();
    const items = [...part(root, "queue-panel")!.querySelectorAll("[data-queued]")];
    expect(items.length).toBe(6);
    for (const li of items) for (const a of li.querySelectorAll("a")) expect(a.getAttribute("href")).toMatch(/^https:\/\/github\.com\//);
    expect(items.filter((li) => li.querySelector("a") === null).length).toBe(1);
    app.stop();
  });

  it("follows the scope chip", async () => {
    const { root, app } = await boot(copy("phase2-full"));
    root.querySelector<HTMLButtonElement>('button[data-scope="testbed"]')!.click();
    part(root, "count-queued")!.click();
    const panel = part(root, "queue-panel")!;
    expect([...panel.querySelectorAll("[data-queued]")].map((n) => n.getAttribute("data-queued"))).toEqual(["agent-testbed#52", "agent-testbed#53"]);
    app.stop();
  });

  it("closes on Escape, on the Close button and on a tap outside, not on a tap inside", async () => {
    const { root, app } = await boot(copy("phase2-full"));
    const open = () => part(root, "count-queued")!.click();
    open();
    part(root, "queue-panel")!.click();
    expect(part(root, "queue-panel")).not.toBeNull();
    root.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(part(root, "queue-panel")).toBeNull();
    open();
    part(root, "queue-backdrop")!.click();
    expect(part(root, "queue-panel")).toBeNull();
    open();
    part(root, "queue-close")!.click();
    expect(part(root, "queue-panel")).toBeNull();
    app.stop();
  });

  it("isn't offered when nothing is queued", () => {
    const s = snap(copy("idle-empty-queue"));
    const now = Date.parse(s.factory.generatedAt) + 5_000;
    const feed = feedState({ now, startedAt: now - 10_000, lastSuccessAt: now, generatedAt: [s.factory.generatedAt] });
    const view = renderDesktop(s, feed, now);
    expect(part(view, "count-queued")!.tagName).toBe("DIV");
  });
});

describe("the idle line", () => {
  it("shows the reason and detail, and nothing for dormant sources", () => {
    expect(idleLine({ idle: { reason: "waiting_on_review", detail: "#270's review" } })).toBe("Idle: waiting on review (#270's review)");
    expect(idleLine({ idle: { reason: "no_ready_work", detail: "" } })).toBe("Idle: no ready work");
    expect(idleLine({ idle: { reason: "waiting_on_review", detail: "#9" }, dormant: true })).toBeNull();
    expect(idleLine({})).toBeNull();
  });

  it("appears on each idle source and in the work panel, never for a dormant source", async () => {
    const { root, app } = await boot(data("phase2-full", withIdle));
    const lines = all(root, "source-idle").map((n) => [n.closest("[data-source]")!.getAttribute("data-source"), text(n)]);
    expect(lines).toEqual([
      ["source-b", "Idle: waiting on review (#270's review)"],
      ["factory", "Idle: no ready work"],
    ]);
    expect(all(part(root, "work")!, "idle-line").map(text)).toEqual(["source-b: Idle: waiting on review (#270's review)", "factory: Idle: no ready work"]);
    app.stop();
  });

  it("follows the scope in the work panel", async () => {
    const d = data("phase2-full", withIdle);
    const s = snap(d);
    const { chips } = chipViews(s, null);
    expect(chips.length).toBeGreaterThan(1);
    const { root, app } = await boot(d);
    root.querySelector<HTMLButtonElement>('button[data-scope="factory"]')!.click();
    expect(all(part(root, "work")!, "idle-line").map(text)).toEqual(["factory: Idle: no ready work"]);
    app.stop();
  });

  it("renders as today on a feed without the fields", async () => {
    const d = copy("phase2-full");
    const { root, app } = await boot(d);
    expect(all(root, "source-idle")).toEqual([]);
    expect(all(root, "idle-line")).toEqual([]);
    app.stop();
    const s = snap(copy("phase2-absent"));
    expect(idleLines({ key: "all", label: "All", repos: null }, s)).toEqual([]);
  });
});
