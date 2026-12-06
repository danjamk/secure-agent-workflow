// @vitest-environment happy-dom
// The app shell and the control room (W1-5), rendered in happy-dom against the
// route contract's fixtures (W1-1).
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkFactory, checkRuns, checkWaiting, type Fetch, type Run } from "../src/api";
import {
  bannerRow,
  PAGER_QUERY,
  REFRESH_MS,
  renderDesktop,
  renderPager,
  NEXT_ROWS,
  RUN_ROWS,
  TITLE_MIN,
  shortProfile,
  startApp,
  wireHoverCards,
  type Snapshot,
} from "../src/app";
import { clock, costView, feedState, runsView, waitingView, type FeedState } from "../src/view";

type Raw = { waiting: unknown; runs: unknown; factory: unknown };

const raw = import.meta.glob<Raw>("./fixtures/*.json", { eager: true, import: "default" });
const NAMES = [
  "working",
  "healthy",
  "paused-spend",
  "paused-operator",
  "stopping",
  "stopped",
  "combined-running",
  "idle-empty-queue",
  "combined-paused-source",
  "combined-two-sources",
  "controls-single-source",
  "usage-none",
  "usage-session-hit",
  "usage-paused",
  "usage-by-source",
  "phase2-full",
  "phase2-absent",
];

function rawFixture(name: string): Raw {
  const f = raw[`./fixtures/${name}.json`];
  if (!f) throw new Error(`no fixture ${name}`);
  return JSON.parse(JSON.stringify(f)) as Raw;
}

function fixture(name: string): Snapshot {
  const f = rawFixture(name);
  return { waiting: checkWaiting(f.waiting, ""), runs: checkRuns(f.runs, ""), factory: checkFactory(f.factory, "") };
}

const generated = (s: Snapshot) => Date.parse(s.factory.generatedAt);

function live(s: Snapshot): { feed: FeedState; now: number } {
  const now = generated(s) + 5_000;
  return { now, feed: feedState({ now, startedAt: now - 10_000, lastSuccessAt: now, generatedAt: [s.factory.generatedAt] }) };
}

function lost(s: Snapshot): { feed: FeedState; now: number } {
  const lastSuccessAt = generated(s) + 1_000;
  const now = lastSuccessAt + 31_000;
  return { now, feed: feedState({ now, startedAt: generated(s), lastSuccessAt, generatedAt: [s.factory.generatedAt] }) };
}

function desktop(name: string, state: "live" | "lost" = "live"): { s: Snapshot; page: HTMLElement } {
  const s = fixture(name);
  const { feed, now } = state === "live" ? live(s) : lost(s);
  const page = renderDesktop(s, feed, now, undefined, "three", undefined, null, undefined, true);
  document.body.replaceChildren(page);
  return { s, page };
}

const text = (node: Element | null | undefined) => node?.textContent ?? "";
const q = (page: Element, selector: string) => page.querySelector<HTMLElement>(selector);
const runRows = (page: Element) => [...page.querySelectorAll<HTMLElement>('[data-section="runs"] [data-run]')];
const row = (page: Element, issue: number) => runRows(page).find((r) => text(r.querySelector(".oc-issue")).endsWith(`#${issue}`))!;
/** The dial's readout: the gauge's own text, not a run's cost. */
const gaugeText = (page: Element) => text(q(page, '[data-section="spend"] .oc-gauge'));

describe("the control room with each fixture", () => {
  for (const name of NAMES) {
    it(`renders ${name}`, () => {
      const { s, page } = desktop(name);
      expect(page.dataset.layout).toBe("desktop");
      expect(text(q(page, "header"))).toContain("Operator console");
      expect(text(q(page, "header"))).toContain(`@${s.factory.operator.login}`);
      expect(text(q(page, "header"))).toContain(`slots ${s.factory.slots.used}/${s.factory.slots.cap}`);
      expect(text(q(page, "header"))).toContain(`merged today ${s.factory.mergedToday}`);
      expect(text(q(page, "header .oc-feed"))).toMatch(/^live · \d{1,2}:\d\d [AP]M [A-Z]{3,4}$/);

      const view = waitingView(s.waiting, s.factory);
      expect(page.querySelectorAll('[data-part="waiting-card"]')).toHaveLength(view.cards.filter((c) => "item" in c && c.item !== undefined).length);
      expect(page.querySelectorAll('[data-part="running-card"]')).toHaveLength(s.runs.runs.filter((r) => r.state === "running").length);
      expect(gaugeText(page)).toContain(`$${s.factory.spend.todayUsd.toFixed(2)}`);
      // Never approve or merge in the console: no buttons but Stop, the gauge's face toggle, Check now, the scope chips and the Deploy panel's keys.
      for (const b of page.querySelectorAll("button")) {
        const allowed = ["oc-stop", "oc-seg__key", "oc-copy"].some((c) => b.classList.contains(c)) || b.closest(".oc-log") !== null;
        expect(allowed || ["data-check-source", "data-check-sources", "data-scope", "data-tab-select", "data-deploy-hold", "data-deploy-toggle", "data-spend-toggle", "data-queue-toggle"].some((a) => b.hasAttribute(a))).toBe(true);
        expect(text(b)).not.toMatch(/approve|merge/i);
      }
      // Every link leaves for GitHub, is the run's log, or opens History, relative to the page.
      for (const a of page.querySelectorAll("a")) expect(a.getAttribute("href")).toMatch(/^(https:\/\/github\.com\/|api\/|history\.html|#deploy$)/);
    });
  }
});

describe("the working fixture", () => {

  it("puts the scope, slots, merged today, feed and login in the header", () => {
    const { page } = desktop("working");
    const head = text(q(page, "header"));
    expect(text(q(page, '[data-part="scope"]'))).toBe("3 REPOS · 1 WAVE ACTIVE");
    expect(head).toContain("slots 2/3");
    expect(head).toContain("merged today 2");
    expect(text(q(page, "header .oc-feed"))).toBe("live · 8:20 AM CST");
    expect(head).toContain("@danjamk");
  });

  it("has no banner row while live and dispatching", () => {
    const { page } = desktop("working");
    expect(q(page, '[data-part="banner"]')).toBeNull();
  });







  it("has Stop on running rows only", () => {
    const { page } = desktop("working");
    for (const r of runRows(page)) expect(r.querySelector(".oc-stop") !== null).toBe(r.dataset.state === "running");
  });

  it("shows the top four costs by run, then the rest, adding up to the gauge", () => {
    const { s, page } = desktop("working");
    const panel = q(page, '[data-part="by-run"]')!;
    const costs = costView(s.runs, s.factory);
    expect(panel.querySelectorAll(".oc-bullet")).toHaveLength(4);
    expect(text(panel)).toContain(`+ ${costs.more.count} more · $${costs.more.usd.toFixed(2)} total`);
    expect(q(page, '[data-part="cost-mismatch"]')).toBeNull();
  });

});

describe("states", () => {

  it("puts the queue paused for spend in the banner row", () => {
    const { page } = desktop("paused-spend");
    const banner = q(page, '[data-part="banner"]')!;
    expect(text(banner.querySelector(".oc-lamp"))).toBe("▲ QUEUEpaused for spend");
    expect(text(banner)).toContain("Daily limit of $75 reached");
    expect(text(banner)).toContain("until the reset at 6:00 PM CST");
    expect(text(q(page, ".oc-gauge__pause"))).toBe("paused · resets 6:00 PM CST");
  });



  it("has no Stop on a feed without the stop route", () => {
    const { s, page } = desktop("paused-operator");
    expect(s.factory.stopAvailable).toBe(false);
    expect(page.querySelectorAll(".oc-stop")).toHaveLength(0);
  });
});

describe("feed lost", () => {


  it("leaves Stop out of the note on a feed without the stop route", () => {
    const s = fixture("paused-operator");
    const { feed } = lost(s);
    expect(text(bannerRow(s, feed)?.querySelector('[data-part="feed-note"]'))).toBe(`Showing the last update from ${feedClock(feed)}`);
  });

  it("shares one banner row with the queue paused for spend", () => {
    const { page } = desktop("paused-spend", "lost");
    const banner = q(page, '[data-part="banner"]')!;
    expect([...banner.querySelectorAll(".oc-lamp")].map(text)).toEqual(["▲ QUEUEpaused for spend"]);
    expect(text(banner)).toContain("Daily limit of $75 reached");
    expect(text(banner)).toContain("Showing the last update from");
  });
});

function feedClock(feed: FeedState): string {
  if (feed.state !== "lost" || feed.lastFreshAt === null) throw new Error("not lost");
  return clock(feed.lastFreshAt);
}

describe("helpers", () => {
  it("shortens medium profiles as the reference rows do", () => {
    expect(shortProfile("standard-medium")).toBe("standard-med");
    expect(shortProfile("frontier-high")).toBe("frontier-high");
  });

});

// ---- The pager -------------------------------------------------------------

function pager(name: string, state: "live" | "lost" = "live"): { s: Snapshot; page: HTMLElement } {
  const s = fixture(name);
  const { feed, now } = state === "live" ? live(s) : lost(s);
  const page = renderPager(s, feed, now, undefined, undefined, null, "waiting", undefined, true);
  document.body.replaceChildren(page);
  return { s, page };
}

const runningRows = (page: Element) => runRows(page).filter((r) => r.dataset.state === "running");

describe("the pager", () => {






  it("renders no Stop on a feed without the stop route", () => {
    const { page } = pager("paused-operator");
    expect(page.querySelectorAll("button.oc-stop")).toHaveLength(0);
  });

  it("explains a spend pause in the notice", () => {
    const { page } = pager("paused-spend");
    expect(text(q(page, '[data-part="spend-note"]'))).toContain("Queue paused for spend");
  });


  it("says when no update has arrived yet", () => {
    const s = fixture("working");
    const { now } = lost(s);
    const feed = feedState({ now, startedAt: now - 31_000, lastSuccessAt: null, generatedAt: [] });
    const page = renderPager(null, feed, now);
    expect(text(q(page, '[data-part="feed-note"]'))).toBe("No update has arrived yet.");
    expect(q(page, '[data-part="connecting"]')).not.toBeNull();
  });
});

// ---- The shell -------------------------------------------------------------

type Media = { matches: boolean; listeners: Array<() => void>; addEventListener(type: "change", l: () => void): void };

function media(matches: boolean): Media {
  const m: Media = { matches, listeners: [], addEventListener: (_t, l) => void m.listeners.push(l) };
  return m;
}

/** A fetch that answers with a fixture, with `generatedAt` moved to the fake clock's now. */
function feedFetch(name: string): { fetch: Fetch; calls: string[]; fail: { on: boolean } } {
  const calls: string[] = [];
  const fail = { on: false };
  const fetch: Fetch = async (url) => {
    // The version line's own files (#168) aren't API calls; a host without them answers 404.
    if (!url.startsWith("api/")) return new Response("not found", { status: 404 });
    calls.push(url);
    if (fail.on) throw new TypeError("network down");
    const f = rawFixture(name) as Record<string, { generatedAt: string }>;
    const route = url.replace(/^api\//, "").replace(/\?.*$/, "");
    const body = f[route];
    if (!body) return new Response("not found", { status: 404 });
    body.generatedAt = new Date(Date.now()).toISOString();
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "text/plain" } });
  };
  return { fetch, calls, fail };
}

describe("the app shell", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  const START = Date.parse("2026-11-24T14:20:00Z");

  async function boot(matches = false) {
    vi.useFakeTimers({ now: START });
    const root = document.createElement("div");
    document.body.appendChild(root);
    const net = feedFetch("working");
    const m = media(matches);
    const app = startApp({ root, fetch: net.fetch, matchMedia: () => m });
    await vi.advanceTimersByTimeAsync(0);
    return { root, net, m, app };
  }

  it("fetches the three read routes, relative to the page, and renders", async () => {
    const { root, net, app } = await boot();
    expect(net.calls.sort()).toEqual(["api/factory", "api/runs", "api/waiting"]);
    expect(root.querySelectorAll('[data-part="waiting-card"]')).toHaveLength(3);
    expect(root.querySelectorAll('[data-run]')).toHaveLength(7);
    expect(text(root.querySelector(".oc-feed"))).toMatch(/^live/);
    app.stop();
  });

  it("fetches again every 15 seconds", async () => {
    const { net, app } = await boot();
    expect(net.calls).toHaveLength(3);
    await vi.advanceTimersByTimeAsync(REFRESH_MS);
    expect(net.calls).toHaveLength(6);
    await vi.advanceTimersByTimeAsync(REFRESH_MS);
    expect(net.calls).toHaveLength(9);
    app.stop();
    await vi.advanceTimersByTimeAsync(REFRESH_MS * 2);
    expect(net.calls).toHaveLength(9);
  });

  it("turns feed lost after 30 seconds without a fetch, keeping the last data", async () => {
    const { root, net, app } = await boot();
    net.fail.on = true;
    await vi.advanceTimersByTimeAsync(29_000);
    expect(root.querySelector(".oc-feed--lost")).toBeNull();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(text(root.querySelector(".oc-feed"))).toBe("FEED LOST 00:30");
    expect(root.querySelectorAll('[data-part="waiting-card"].oc-degraded')).toHaveLength(3);
    expect(root.querySelectorAll('[data-run]')).toHaveLength(7);
    root.querySelector<HTMLElement>("button[data-spend-toggle]")!.click();
    expect(text(root.querySelector('[data-section="spend"] .oc-gauge'))).toContain("$41.20");
    expect(text(root.querySelector('[data-part="running-card"] [data-part="stage"]'))).toBe("running?");

    // The chip counts up each second.
    await vi.advanceTimersByTimeAsync(4_000);
    expect(text(root.querySelector(".oc-feed"))).toBe("FEED LOST 00:34");

    // The feed comes back on the next fetch.
    net.fail.on = false;
    await vi.advanceTimersByTimeAsync(REFRESH_MS);
    expect(root.querySelector(".oc-feed--lost")).toBeNull();
    expect(root.querySelector(".oc-degraded")).toBeNull();
    app.stop();
  });

  it("shows connecting, then feed lost, when nothing ever arrives", async () => {
    vi.useFakeTimers({ now: START });
    const root = document.createElement("div");
    const app = startApp({ root, fetch: async () => Promise.reject(new TypeError("down")), matchMedia: () => media(false) });
    await vi.advanceTimersByTimeAsync(0);
    expect(text(root.querySelector('[data-part="connecting"]'))).toBe("Connecting to the feed…");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(text(root.querySelector(".oc-feed"))).toBe("FEED LOST --:--");
    expect(text(root.querySelector('[data-part="feed-note"]'))).toBe("No update has arrived yet");
    app.stop();
  });

  it("keeps focus on the same control across a re-render", async () => {
    const { root, app } = await boot();
    const stop = root.querySelector<HTMLButtonElement>(".oc-stop")!;
    stop.focus();
    await vi.advanceTimersByTimeAsync(60_000);
    const again = root.querySelector<HTMLButtonElement>(".oc-stop")!;
    expect(again).not.toBe(stop);
    expect(document.activeElement).toBe(again);
    app.stop();
  });

  it("keeps focus on the chosen scope chip when the header's Check now comes or goes with the scope", async () => {
    vi.useFakeTimers({ now: START });
    const root = document.createElement("div");
    document.body.appendChild(root);
    const net = feedFetch("phase2-full");
    // The factory's own source offers no Check now, so its chip drops the button and the others bring it back.
    const fetch: Fetch = async (url) => {
      const res = await net.fetch(url);
      if (!url.startsWith("api/factory")) return res;
      const body = (await res.json()) as { sources?: { source: string; controls?: Record<string, boolean> }[] };
      for (const src of body.sources ?? []) if (src.source === "factory") src.controls = { ...src.controls, check: false };
      return new Response(JSON.stringify(body), { status: 200 });
    };
    const app = startApp({ root, fetch, matchMedia: () => media(false) });
    await vi.advanceTimersByTimeAsync(0);
    const keys = [...root.querySelectorAll<HTMLElement>("[data-scope]")].map((b) => b.getAttribute("data-scope")!);
    expect(keys.length).toBeGreaterThan(2);
    const seen = new Set<boolean>();
    for (const key of keys) {
      root.querySelector<HTMLElement>(`[data-scope="${key}"]`)!.focus();
      root.querySelector<HTMLElement>(`[data-scope="${key}"]`)!.click();
      await vi.advanceTimersByTimeAsync(0);
      seen.add(root.querySelector('[data-part="check-scope"]') !== null);
      expect((document.activeElement as HTMLElement).getAttribute("data-scope")).toBe(key);
    }
    app.stop();
    // Guard the test itself: it only proves anything if Check now did come or go along the way.
    expect(seen.size).toBe(2);
  });

  it("switches to the pager below 700px wide", async () => {
    const { root, m, app } = await boot(false);
    expect(app.layout()).toBe("desktop");
    expect(root.firstElementChild?.getAttribute("data-layout")).toBe("desktop");
    m.matches = true;
    for (const l of m.listeners) l();
    expect(app.layout()).toBe("pager");
    expect(root.firstElementChild?.getAttribute("data-layout")).toBe("pager");
    app.stop();
  });

  it("asks for the pager by width", () => {
    expect(PAGER_QUERY).toBe("(max-width: 699.98px)");
  });
});

// ---- Now and Next ----------------------------------------------------------

const rows = (page: Element, selector: string) => [...page.querySelectorAll<HTMLElement>(selector)];
const nowRows = (page: Element) => rows(page, '[data-section="now"] [data-now]');
const nextRows = (page: Element) => rows(page, '[data-section="next"] [data-queued]');
const compact = (node: Element | null | undefined) => text(node).replace(/\s+/g, " ").trim();

describe("the version footer (#168)", () => {
  it("shows the version and install time from version.json", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-11-24T14:20:00Z") });
    const root = document.createElement("div");
    document.body.appendChild(root);
    const net = feedFetch("working");
    const fetch: Fetch = async (url) =>
      url === "version.json"
        ? new Response(JSON.stringify({ version: "0.1.32-482c91d", installedAt: "2026-12-02T14:21:48Z" }))
        : net.fetch(url);
    const app = startApp({ root, fetch, matchMedia: () => media(false) });
    await vi.advanceTimersByTimeAsync(0);
    expect(text(root.querySelector('[data-part="version"]'))).toBe("console 0.1.32-482c91d · installed Dec 2, 8:21 AM CST");
    app.stop();
    vi.useRealTimers();
    document.body.replaceChildren();
  });
});
