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
  const page = renderDesktop(s, feed, now);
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
      expect(page.querySelectorAll('[data-section="waiting"] .oc-alarm')).toHaveLength(view.count);
      expect(runRows(page)).toHaveLength(Math.min(RUN_ROWS, s.runs.runs.length));
      expect(gaugeText(page)).toContain(`$${s.factory.spend.todayUsd.toFixed(2)}`);
      // Never approve or merge in the console: no buttons but Stop, the gauge's face toggle, Check now and the scope chips.
      for (const b of page.querySelectorAll("button")) {
        const allowed = ["oc-stop", "oc-seg__key"].some((c) => b.classList.contains(c)) || b.closest(".oc-log") !== null;
        expect(allowed || ["data-check-source", "data-check-sources", "data-scope"].some((a) => b.hasAttribute(a))).toBe(true);
        expect(text(b)).not.toMatch(/approve|merge/i);
      }
      // Every link leaves for GitHub, is the run's log, or opens History, relative to the page.
      for (const a of page.querySelectorAll("a")) expect(a.getAttribute("href")).toMatch(/^(https:\/\/github\.com\/|api\/|history\.html)/);
    });
  }
});

describe("the working fixture", () => {
  it("shows 3 waiting items, 7 runs and $41.20 on the gauge", () => {
    const { page } = desktop("working");
    expect(page.querySelectorAll('[data-section="waiting"] .oc-alarm')).toHaveLength(3);
    expect(text(q(page, '[data-part="waiting-count"]'))).toBe("3");
    expect(runRows(page)).toHaveLength(7);
    expect(gaugeText(page)).toContain("$41.20");
  });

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

  it("orders waiting blocked, approval, failed", () => {
    const { page } = desktop("working");
    const heads = [...page.querySelectorAll('[data-section="waiting"] .oc-tag')].map(text);
    expect(heads).toEqual(["BLOCKED", "TIER 2", "FAILED"]);
  });

  it("lists runs newest first on one row height, running rows tinted", () => {
    const { s, page } = desktop("working");
    expect(runRows(page).map((r) => r.dataset.run)).toEqual(runsView(s.runs).map((r) => r.id));
    for (const r of runRows(page)) {
      const running = r.dataset.state === "running";
      expect(r.style.getPropertyValue("min-height")).toBe("56px");
      expect(r.style.getPropertyValue("background") !== "").toBe(running);
    }
  });

  it("gives the header row the rows' columns", () => {
    const { page } = desktop("working");
    const heads = page.querySelector('[data-section="runs"] [role="row"]') as HTMLElement;
    expect(heads.style.getPropertyValue("grid-template-columns")).toBe(row(page, 42).style.getPropertyValue("grid-template-columns"));
  });

  it("fills every column of a running row: the title over its meta line", () => {
    const { page } = desktop("working");
    const r = row(page, 42);
    const cells = [...r.children].map(text);
    expect(cells[0]).toBe("running");
    expect(text(r.querySelector('[data-part="title"]'))).toBe("Snapshot the run profile at dispatch");
    expect(text(r.querySelector('[data-part="elapsed"]'))).toBe("18m");
    expect(text(r.querySelector('[data-part="profile"]'))).toBe("standard-med · sonnet-4.5");
    expect(cells[1]).toContain("#42");
    expect(cells[2]).toBe("$7.18");
    expect(cells[3]).toBe("PR ↗Log ↗");
    expect(r.querySelector(".oc-stop")?.getAttribute("aria-label")).toBe("Hold to stop run 42");
  });

  it('marks an escalated run "▲ escalated" after its title', () => {
    const { page } = desktop("working");
    expect(text(row(page, 50).querySelector('[data-part="escalated"]'))).toBe("▲ escalated");
    expect(row(page, 42).querySelector('[data-part="escalated"]')).toBeNull();
  });

  it("links a run without a PR to its issue", () => {
    const { page } = desktop("working");
    const links = [...row(page, 48).children[3]!.querySelectorAll("a")].map(text);
    expect(links).toEqual(["Issue ↗", "Log ↗"]);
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

  it("summarizes the last 24 hours under the table", () => {
    const { page } = desktop("working");
    expect(text(q(page, '[data-section="runs"]'))).toContain("2 merged · 1 failed · 0 stopped in the last 24 h.");
  });
});

describe("the runs table's cutoff", () => {
  it('links the runs past the cutoff as "N more today"', () => {
    const s = fixture("working");
    const base = s.runs.runs.find((r) => r.state === "merged")!;
    const extra: Run[] = Array.from({ length: 9 }, (_, i) => ({
      ...base,
      id: `extra-${i}`,
      issue: { ...base.issue, number: 100 + i },
      startedAt: `2026-11-24T0${i}:00:00Z`,
      endedAt: `2026-11-24T0${i}:30:00Z`,
      costUsd: 0,
    }));
    s.runs.runs.push(...extra);
    const { feed, now } = live(s);
    const page = renderDesktop(s, feed, now);
    expect(runRows(page)).toHaveLength(RUN_ROWS);
    const more = [...page.querySelectorAll('[data-section="runs"] a')].find((a) => text(a).includes("more"));
    expect(text(more)).toBe("6 more today ↗");
    expect(more?.getAttribute("href")).toMatch(/^https:\/\/github\.com\//);
  });

  it("has no more link within the cutoff", () => {
    const { page } = desktop("working");
    expect([...page.querySelectorAll('[data-section="runs"] a')].some((a) => text(a).includes("more"))).toBe(false);
  });
});

describe("states", () => {
  it("shows the healthy state's empty well", () => {
    const { s, page } = desktop("healthy");
    expect(text(q(page, '[data-part="waiting-empty"]'))).toContain("Line running normally");
    expect(text(q(page, '[data-part="waiting-empty"]'))).toContain(`${s.factory.mergedToday} merged today.`);
  });

  it("puts the queue paused for spend in the banner row", () => {
    const { page } = desktop("paused-spend");
    const banner = q(page, '[data-part="banner"]')!;
    expect(text(banner.querySelector(".oc-lamp"))).toBe("▲ QUEUEpaused for spend");
    expect(text(banner)).toContain("Daily limit of $75 reached");
    expect(text(banner)).toContain("until the reset at 6:00 PM CST");
    expect(text(q(page, ".oc-gauge__pause"))).toBe("paused · resets 6:00 PM CST");
  });

  it("shows a stopping run's log and a disabled Stop", () => {
    const { page } = desktop("stopping");
    const r = row(page, 42);
    const stop = r.querySelector<HTMLButtonElement>(".oc-stop")!;
    expect(stop.dataset.state).toBe("stopping");
    expect(stop.disabled).toBe(true);
    const log = text(r.nextElementSibling?.querySelector(".oc-log"));
    expect(log).toContain("installation token revoked");
    expect(log).toContain("tearing down sandbox");
  });

  it("shows who stopped a run, and when, in the profile column", () => {
    const { s, page } = desktop("stopped");
    const run = s.runs.runs.find((r) => r.state === "stopped")!;
    const r = row(page, run.issue.number);
    expect(text(r.querySelector('[data-part="profile"]'))).toMatch(new RegExp(`^@${run.stoppedBy} \\d{1,2}:\\d\\d [AP]M [A-Z]{3,4}$`));
    expect(r.querySelector(".oc-stop")).toBeNull();
    expect(text(r.nextElementSibling?.querySelector(".oc-log"))).toContain("sandbox torn down");
  });

  it("has no Stop on a feed without the stop route", () => {
    const { s, page } = desktop("paused-operator");
    expect(s.factory.stopAvailable).toBe(false);
    expect(page.querySelectorAll(".oc-stop")).toHaveLength(0);
  });
});

describe("feed lost", () => {
  it("strikes stale values, desaturates cards, reads running? and blanks nothing", () => {
    const { page } = desktop("working", "lost");
    expect(text(q(page, "header .oc-feed"))).toBe("FEED LOST 00:32");
    expect(q(page, "header .oc-feed")?.classList.contains("oc-feed--lost")).toBe(true);
    expect(q(page, '[data-part="slots"]')?.classList.contains("oc-stale")).toBe(true);
    expect(q(page, '[data-part="merged"]')?.classList.contains("oc-stale")).toBe(true);
    expect(text(q(page, '[data-part="feed-note"]'))).toBe("Showing the last update from 8:20 AM CST · Stop still works");
    expect(text(q(page, '[data-part="banner"] .oc-lamp'))).toBe("▲ FEEDlost");

    const cards = page.querySelectorAll('[data-section="waiting"] .oc-alarm');
    expect(cards).toHaveLength(3);
    for (const c of cards) expect(c.classList.contains("oc-degraded")).toBe(true);
    expect(text(q(page, '[data-part="waiting-count"]'))).toBe("3 · last known");
    expect(q(page, '[data-section="spend"] .oc-gauge')?.classList.contains("oc-degraded")).toBe(true);
    expect(q(page, '[data-section="runs"] .oc-panel')?.classList.contains("oc-degraded")).toBe(true);
    expect(text(q(page, '[data-section="runs"] .oc-cap'))).toBe("Last known · 8:20 AM CST");

    expect(runRows(page)).toHaveLength(7);
    expect(gaugeText(page)).toContain("$41.20");
    const r = row(page, 42);
    expect(text(r.children[0])).toBe("running?");
    expect(q(r, '[data-part="elapsed"]')?.classList.contains("oc-stale")).toBe(true);
    expect(q(r, '[data-part="cost"]')?.classList.contains("oc-stale")).toBe(true);
    // Elapsed stops at the last fresh data, not the clock.
    expect(text(q(r, '[data-part="elapsed"]'))).toBe("18m");
    expect(text(row(page, 40).children[0])).toBe("merged");
    // Stop still works while the feed is lost.
    expect(r.querySelector(".oc-stop")).not.toBeNull();
  });

  it("says a stop confirms when the feed returns", () => {
    const { page } = desktop("stopping", "lost");
    expect(text(row(page, 42).nextElementSibling)).toContain("confirms when the feed returns");
  });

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

describe("the hover card", () => {
  it("opens on keyboard focus and hover, and closes on blur, leave and Escape", () => {
    const { page } = desktop("working");
    wireHoverCards(page);
    const wrap = row(page, 42).querySelector<HTMLElement>(".oc-tokenwrap")!;
    const card = wrap.querySelector<HTMLElement>(".oc-hover")!;
    const token = wrap.querySelector<HTMLElement>(".oc-issue")!;
    expect(token.getAttribute("aria-describedby")).toBe(card.id);
    expect(text(card)).toContain("secure-agent-workflow #42 Snapshot the run profile at dispatch");

    token.focus();
    expect(card.classList.contains("oc-hover--open")).toBe(true);
    token.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(card.classList.contains("oc-hover--open")).toBe(false);
    token.blur();

    wrap.dispatchEvent(new MouseEvent("mouseenter"));
    expect(card.classList.contains("oc-hover--open")).toBe(true);
    wrap.dispatchEvent(new MouseEvent("mouseleave"));
    expect(card.classList.contains("oc-hover--open")).toBe(false);
  });

  it("opens on the body, outside any filtered or scrolling panel, and returns on close", () => {
    const { page } = desktop("working");
    wireHoverCards(page);
    const wrap = row(page, 42).querySelector<HTMLElement>(".oc-tokenwrap")!;
    const card = wrap.querySelector<HTMLElement>(".oc-hover")!;
    wrap.dispatchEvent(new MouseEvent("mouseenter"));
    expect(card.parentElement).toBe(document.body);
    expect(card.style.position).toBe("fixed");
    wrap.dispatchEvent(new MouseEvent("mouseleave"));
    expect(card.parentElement).toBe(wrap);
    card.remove();
  });
});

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
  const page = renderPager(s, feed, now);
  document.body.replaceChildren(page);
  return { s, page };
}

const runningRows = (page: Element) => runRows(page).filter((r) => r.dataset.state === "running");

describe("the pager", () => {
  it("renders working: three compact cards, seven runs, the spend strip", () => {
    const { page } = pager("working");
    expect(page.dataset.layout).toBe("pager");
    const sections = [...page.querySelectorAll<HTMLElement>("[data-section]")].map((n) => n.dataset.section);
    expect(sections).toEqual(["now", "waiting", "next", "runs", "spend"]);
    expect(page.querySelectorAll('[data-section="waiting"] .oc-alarm.oc-alarm--compact')).toHaveLength(3);
    expect(text(q(page, '[data-part="waiting-count"]'))).toBe("3");
    expect(runRows(page)).toHaveLength(7);
    expect(text(q(page, '[data-part="runs-cap"]'))).toBe("Last 24 hours · 2 running");
    expect(q(page, ".oc-gauge-strip")).not.toBeNull();
    expect(q(page, ".oc-dial, .oc-gauge")).toBeNull();
    expect(text(q(page, '[data-section="spend"]'))).toContain("$41.20");
    expect(q(page, '[data-part="banner"]')).toBeNull();
    expect(text(q(page, ".oc-header"))).toContain("@");
  });

  it("expands running rows with figures, profile, links and a 44px Hold to stop", () => {
    const { page } = pager("working");
    const rows = runningRows(page);
    expect(rows).toHaveLength(2);
    const r42 = row(page, 42);
    expect(text(r42)).toContain("Snapshot the run profile at dispatch");
    expect(text(q(r42, '[data-part="profile"]'))).toMatch(/^standard-medium · .+ · budget 61%$/);
    expect(text(q(r42, '[data-part="figures"]'))).toMatch(/^\S+ · \$\d+\.\d\d$/);
    const links = [...r42.querySelectorAll("a")].map((a) => text(a));
    expect(links).toEqual(expect.arrayContaining(["PR ↗", "Log ↗"]));
    const stop = r42.querySelector<HTMLButtonElement>("button.oc-stop")!;
    expect(stop.getAttribute("aria-label")).toBe("Hold to stop run 42");
    expect(text(stop)).toBe("Hold to stop");
    expect(stop.style.getPropertyValue("height")).toBe("44px");
    expect(stop.style.getPropertyValue("min-height")).toBe("44px");
    expect(text(q(row(page, 50), '[data-part="profile"]'))).toMatch(/^escalated → /);
  });

  it("keeps other rows on one line with state, issue, title and cost", () => {
    const { page } = pager("working");
    const r41 = row(page, 41);
    expect(r41.dataset.state).toBe("merged");
    expect(r41.querySelector("button")).toBeNull();
    expect(r41.querySelector('[data-part="profile"]')).toBeNull();
    expect(text(q(r41, '[data-part="cost"]'))).toMatch(/^\$\d+\.\d\d$/);
    expect(q(r41, ".oc-status")).not.toBeNull();
  });

  it("renders healthy: Line running normally with the merged-today line", () => {
    const { s, page } = pager("healthy");
    const well = q(page, '[data-part="waiting-empty"]')!;
    expect(text(well)).toContain("Line running normally");
    expect(text(q(well, '[data-part="merged"]'))).toBe(
      `No blocked runs, approvals or failures. ${s.factory.mergedToday} merged today.`,
    );
    expect(page.querySelectorAll('[data-section="waiting"] .oc-alarm')).toHaveLength(0);
    expect(runningRows(page)).toHaveLength(2);
    expect(page.querySelectorAll("button.oc-stop")).toHaveLength(2);
  });

  it("renders stopped: who stopped it and when, and the completed log", () => {
    const { page } = pager("stopped");
    const r42 = row(page, 42);
    expect(r42.dataset.state).toBe("stopped");
    expect(text(q(r42, '[data-part="stopped-by"]'))).toBe("@danjamk 8:21 AM CST");
    expect(r42.querySelector("button")).toBeNull();
    expect(r42.querySelectorAll('[data-part="stop-log"] .oc-log__step')).toHaveLength(3);
    expect(runningRows(page).map((r) => text(r.querySelector(".oc-issue")))).toEqual(["secure-agent-workflow #50"]);
  });

  it("shows a stopping run's log under its disabled Stop", () => {
    const { page } = pager("stopping");
    const r42 = row(page, 42);
    const stop = r42.querySelector<HTMLButtonElement>("button.oc-stop")!;
    expect(stop.disabled).toBe(true);
    expect(text(stop)).toBe("Stopping…");
    expect(r42.querySelector('[data-part="stop-log"]')).not.toBeNull();
  });

  it("renders no Stop on a feed without the stop route", () => {
    const { page } = pager("paused-operator");
    expect(page.querySelectorAll("button.oc-stop")).toHaveLength(0);
  });

  it("explains a spend pause in the notice", () => {
    const { page } = pager("paused-spend");
    expect(text(q(page, '[data-part="spend-note"]'))).toContain("Queue paused for spend");
  });

  it("shows feed lost as on desktop: notice, strikes, running?, degraded, nothing blanked", () => {
    const { page } = pager("working", "lost");
    expect(q(page, ".oc-header .oc-feed")?.classList.contains("oc-feed--lost")).toBe(true);
    expect(text(q(page, '[data-part="feed-note"]'))).toMatch(/^Showing the last update from \d{1,2}:\d\d [AP]M [A-Z]{3,4}\. Stop still works\.$/);
    expect(text(q(page, '[data-part="waiting-count"]'))).toBe("3 · stale");
    expect(text(q(page, '[data-part="runs-cap"]'))).toBe("Last known");
    const r42 = row(page, 42);
    expect(text(q(r42, ".oc-status"))).toBe("running?");
    expect(q(r42, '[data-part="figures"]')?.classList.contains("oc-stale")).toBe(true);
    expect(r42.querySelector("button.oc-stop")).not.toBeNull();
    expect(page.querySelectorAll(".oc-alarm.oc-degraded")).toHaveLength(3);
    expect(q(page, ".oc-gauge-strip")?.classList.contains("oc-degraded")).toBe(true);
    expect(runRows(page)).toHaveLength(7);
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
    expect(root.querySelectorAll('[data-section="waiting"] .oc-alarm')).toHaveLength(3);
    expect(root.querySelectorAll('[data-section="runs"] [data-run]')).toHaveLength(7);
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
    expect(root.querySelectorAll('[data-section="waiting"] .oc-alarm.oc-degraded')).toHaveLength(3);
    expect(root.querySelectorAll('[data-section="runs"] [data-run]')).toHaveLength(7);
    expect(text(root.querySelector('[data-section="spend"] .oc-gauge'))).toContain("$41.20");
    expect(text(root.querySelector('[data-run] [role="cell"]'))).toBe("running?");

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

  it("switches to the pager below 760px wide", async () => {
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
    expect(PAGER_QUERY).toBe("(max-width: 759.98px)");
  });
});

// ---- Now and Next ----------------------------------------------------------

const rows = (page: Element, selector: string) => [...page.querySelectorAll<HTMLElement>(selector)];
const nowRows = (page: Element) => rows(page, '[data-section="now"] [data-now]');
const nextRows = (page: Element) => rows(page, '[data-section="next"] [data-queued]');
const compact = (node: Element | null | undefined) => text(node).replace(/\s+/g, " ").trim();

for (const layout of ["desktop", "pager"] as const) {
  const render = (name: string, state: "live" | "lost" = "live") => (layout === "desktop" ? desktop(name, state) : pager(name, state));

  describe(`Now and Next on the ${layout}`, () => {
    it("shows each running run with its title, issue, profile, elapsed and cost so far", () => {
      const { page } = render("combined-running");
      const rs = nowRows(page);
      expect(rs.map((r) => r.dataset.now)).toEqual(["secure-agent-workflow-42-1402", "reference-build-50-1414"]);
      expect(compact(q(page, '[data-part="now-count"]'))).toBe("2");
      const r42 = rs[0]!;
      expect(compact(q(r42, ".oc-issue"))).toBe("secure-agent-workflow #42");
      // A combined feed names each run's source on its meta line.
      expect(compact(q(r42, '[data-part="source"]'))).toBe("factory");
      expect(compact(r42)).toContain("Snapshot the run profile at dispatch");
      expect(compact(q(r42, '[data-part="profile"]'))).toMatch(/^standard-med · \S+/);
      // 14:02 to 14:20:05 on the fixture's clock.
      expect(compact(q(r42, '[data-part="elapsed"]'))).toBe("18m");
      expect(compact(q(r42, '[data-part="cost"]'))).toBe("$7.18");
      expect(compact(rs[1]!)).toContain("running");
    });

    it("keeps Now read-only: Stop stays on the run rows", () => {
      const { page } = render("combined-running");
      expect(q(q(page, '[data-section="now"]')!, "button")).toBeNull();
    });

    it("leaves a run's row under Runs as it was", () => {
      const { page } = render("combined-running");
      expect(runRows(page).map((r) => r.dataset.run)).toHaveLength(4);
    });

    it("lists the queue by source, in the feed's order, with the first reason in words and how many more", () => {
      const { page } = render("combined-running");
      const rs = nextRows(page);
      expect(rs.map((r) => compact(q(r, ".oc-issue")))).toEqual(["secure-agent-workflow #43", "secure-agent-workflow #44", "reference-build #51", "reference-build #54", "agent-testbed #52", "agent-testbed #53"]);
      expect(rs.map((r) => compact(q(r, '[data-part="reason"]')))).toEqual([
        "waiting for #42 · +1 more",
        "area:orchestrator held by #42 · +1 more",
        "no free run slot",
        "waiting on the vendor sandbox",
        "daily spend cap",
        "queue paused",
      ]);
      expect(compact(rs[0]!)).toContain("Gate dispatch on the run profile");
      // The row words its own first reason: no second, differently ordered badge.
      expect(rs.every((r) => r.querySelector(".oc-reason") === null)).toBe(true);
      expect(compact(q(page, '[data-part="next-count"]'))).toBe("6");
    });

    it("says Nothing running with the paused source's reason", () => {
      const { page } = render("combined-paused-source");
      expect(nowRows(page)).toHaveLength(0);
      expect(compact(q(page, '[data-part="now-empty"]'))).toBe("Nothing running");
      expect(rows(page, '[data-part="now-pause"]').map((n) => compact(n))).toEqual([
        "source-c paused by @danjamk: Rotating the agent token",
      ]);
    });

    it("says why a single-source feed is paused, when nothing is running", () => {
      const s = fixture("paused-operator");
      for (const r of s.runs.runs) if (r.state === "running") r.state = "merged";
      const { feed, now } = live(s);
      const page = layout === "desktop" ? renderDesktop(s, feed, now) : renderPager(s, feed, now);
      document.body.replaceChildren(page);
      expect(compact(q(page, '[data-part="now-empty"]'))).toBe("Nothing running");
      expect(rows(page, '[data-part="now-pause"]').map((n) => compact(n))).toEqual([
        "Queue paused by @danjamk: Rotating the agent token",
      ]);
    });

    it("shows an empty queue calmly, with nothing running and no reason", () => {
      const { page } = render("idle-empty-queue");
      expect(compact(q(page, '[data-part="now-empty"]'))).toBe("Nothing running");
      expect(q(page, '[data-part="now-pause"]')).toBeNull();
      expect(compact(q(page, '[data-part="next-empty"]'))).toBe("Nothing queued.");
      expect(compact(q(page, '[data-part="next-count"]'))).toBe("0");
      expect(nextRows(page)).toHaveLength(0);
    });

    it("names no source on a single-source feed", () => {
      const { page } = render("working");
      expect(q(page, '[data-section="now"] [data-part="source"]')).toBeNull();
      expect(q(page, '[data-section="next"] [data-part="source"]')).toBeNull();
      expect(nextRows(page).map((r) => compact(q(r, '[data-part="reason"]')))).toEqual(["waiting for #42", "waiting for #43 · +1 more"]);
    });

    it("strikes through running figures and reads running? when the feed is lost", () => {
      const { page } = render("combined-running", "lost");
      const r = nowRows(page)[0]!;
      expect(compact(r)).toContain("running?");
      expect(q(r, '[data-part="elapsed"]')!.classList.contains("oc-stale")).toBe(true);
      expect(q(r, '[data-part="cost"]')!.classList.contains("oc-stale")).toBe(true);
      expect(q(page, '[data-section="next"] .oc-degraded')).not.toBeNull();
    });

    it("caps a single-source Next and links the rest to the queue in GitHub", () => {
      const s = fixture("working");
      const first = s.factory.queue[0]!;
      s.factory.queue = Array.from({ length: NEXT_ROWS + 3 }, (_, i) => ({ ...first, issue: { ...first.issue, number: 100 + i } }));
      const { feed, now } = live(s);
      const page = layout === "desktop" ? renderDesktop(s, feed, now) : renderPager(s, feed, now);
      document.body.replaceChildren(page);
      expect(nextRows(page)).toHaveLength(NEXT_ROWS);
      expect(rows(page, '[data-part="source-head"]')).toHaveLength(0);
      expect(compact(q(page, '[data-part="next-count"]'))).toBe(String(NEXT_ROWS + 3));
      const more = [...page.querySelectorAll<HTMLAnchorElement>('[data-section="next"] a')].find((a) => compact(a).startsWith("3 more"));
      expect(more?.getAttribute("href")).toMatch(/^https:\/\/github\.com\//);
    });

    describe("on a combined feed with two sources (#169)", () => {
      /** `combined-running` cut to two sources: seven queued for `factory`, three for `source-b`. */
      function twoSources() {
        const s = fixture("combined-running");
        const [a, b] = [s.factory.queue[0]!, s.factory.queue[2]!];
        const issues = (base: typeof a, source: string, from: number, n: number) =>
          Array.from({ length: n }, (_, i) => ({ ...base, source, issue: { ...base.issue, number: from + i, title: `${source} issue ${from + i}` } }));
        s.factory.queue = [...issues(a, "factory", 100, 7), ...issues(b, "source-b", 200, 3)];
        const { feed, now } = live(s);
        const page = layout === "desktop" ? renderDesktop(s, feed, now) : renderPager(s, feed, now);
        document.body.replaceChildren(page);
        return page;
      }

      it("groups Next by source with a header row each, and no source chip on a row", () => {
        const page = twoSources();
        const next = q(page, '[data-section="next"]')!;
        expect(rows(next, '[data-part="source-head"]').map(compact)).toEqual(["factory · 7", "source-b · 3"]);
        // Each header sits above its own rows.
        let current = "";
        const seen: Record<string, string[]> = {};
        for (const n of rows(next, '[data-part="source-head"], [data-queued]')) {
          if (n.dataset.part === "source-head") current = n.dataset.source!;
          else (seen[current] ??= []).push(compact(q(n, '[data-part="title"]')).split(" ")[0]!);
        }
        expect(Object.keys(seen)).toEqual(["factory", "source-b"]);
        for (const [source, titles] of Object.entries(seen)) expect(new Set(titles)).toEqual(new Set([source]));
        expect(next.querySelector('[data-part="source"]')).toBeNull();
        expect(compact(q(page, '[data-part="next-count"]'))).toBe("10");
      });

      it("shows at most five rows per source, then how many more", () => {
        const page = twoSources();
        const next = q(page, '[data-section="next"]')!;
        const titles = nextRows(page).map((r) => compact(q(r, '[data-part="title"]')));
        expect(titles.filter((t) => t.startsWith("factory"))).toHaveLength(5);
        expect(titles.filter((t) => t.startsWith("source-b"))).toHaveLength(3);
        const more = [...next.querySelectorAll<HTMLAnchorElement>("a")].filter((a) => /^\d+ more/.test(compact(a)));
        expect(more.map(compact)).toEqual(["2 more ↗"]);
        expect(more[0]!.getAttribute("href")).toMatch(/^https:\/\/github\.com\//);
      });
    });

    it(`${layout === "pager" ? "has no" : "has"} issue hover cards on Now and Next rows (desktop only, spec 0002)`, () => {
      const { page } = render("combined-running");
      for (const r of [...nowRows(page), ...nextRows(page)]) {
        expect(r.querySelector(".oc-tokenwrap") !== null).toBe(layout === "desktop");
      }
    });

    it("keeps a source named other apart from entries with no source", () => {
      const s = fixture("combined-running");
      const [a, b] = [s.factory.queue[0]!, s.factory.queue[2]!];
      s.factory.queue = [
        { ...a, source: "other" },
        { ...b, repo: "unlisted-repo", source: undefined },
      ];
      const { feed, now } = live(s);
      const page = layout === "desktop" ? renderDesktop(s, feed, now) : renderPager(s, feed, now);
      document.body.replaceChildren(page);
      expect(rows(page, '[data-part="source-head"]').map(compact)).toEqual(["other · 1", "No source · 1"]);
    });

    it("puts the meta line under the title, with one identifier and the reason in plain words", () => {
      const { page } = render("combined-running");
      for (const r of [...nowRows(page), ...nextRows(page)]) {
        const body = q(r, '[data-part="body"]')!;
        expect([...body.children].map((c) => (c as HTMLElement).dataset.part)).toEqual(["title", "meta"]);
        expect(rows(r, ".oc-issue")).toHaveLength(1);
      }
      const meta = q(nextRows(page)[0]!, '[data-part="meta"]')!;
      expect(compact(q(meta, ".oc-issue"))).toBe("secure-agent-workflow #43");
      expect(compact(q(meta, '[data-part="reason"]'))).toBe("waiting for #42 · +1 more");
      expect(meta.style.getPropertyValue("color")).toBe("var(--text-2)");
    });

    it("has no more than one bordered element in any row", () => {
      const { page } = render("combined-running");
      const bordered = (n: HTMLElement) =>
        /\boc-(token|repo|tag|reason|key|stop)\b/.test(n.className) ||
        ["border", "outline", "box-shadow"].some((p) => n.style.getPropertyValue(p) !== "");
      for (const r of [...nowRows(page), ...nextRows(page), ...runRows(page)]) {
        expect(r.style.getPropertyValue("border-bottom"), "rows draw no outline of their own").toBe("");
        expect(rows(r, "*").filter(bordered).length).toBeLessThanOrEqual(1);
      }
    });
  });
}

describe("where Now and Next sit", () => {
  it("puts Sources, then them, at the top of the runs column on the control room", () => {
    const { page } = desktop("combined-running");
    const column = q(page, '[data-part="runs-column"]')!;
    expect([...column.children].map((c) => (c as HTMLElement).dataset.section)).toEqual(["sources", "now", "next", "runs"]);
  });

  it("orders the pager: Now, Sources, Waiting on you, Next, Runs, Spend today", () => {
    const { page } = pager("combined-running");
    expect([...page.querySelectorAll<HTMLElement>("[data-section]")].map((n) => n.dataset.section)).toEqual([
      "now",
      "sources",
      "waiting",
      "next",
      "runs",
      "spend",
    ]);
  });
});

describe("the runs table's titles and headers (#154)", () => {
  it("shows every row's issue title, with the full title on hover and focus", () => {
    const { s, page } = desktop("working");
    for (const r of runRows(page)) {
      const run = s.runs.runs.find((x) => x.id === r.dataset.run)!;
      const title = r.querySelector<HTMLElement>('[data-part="title"]')!;
      expect(run.issue.title).not.toBe("");
      expect(text(title)).toContain(run.issue.title);
      expect(title.getAttribute("title")).toBe(run.issue.title);
      expect(title.getAttribute("tabindex")).toBe("0");
      expect(title.style.getPropertyValue("text-overflow")).toBe("ellipsis");
      expect(title.style.getPropertyValue("min-width")).toBe("0");
    }
  });

  it("shows every pager row's title at 720px", () => {
    const s = fixture("working");
    const { feed, now } = live(s);
    const page = renderPager(s, feed, now);
    for (const run of runsView(s.runs).slice(0, RUN_ROWS)) expect(text(page)).toContain(run.issue.title);
  });

  it("names every column in sentence case and never squeezes the title below its minimum", () => {
    const { page } = desktop("working");
    const headers = [...page.querySelectorAll<HTMLElement>('[data-section="runs"] [role="columnheader"]')];
    const label = (h: HTMLElement) => text(h.querySelector(".oc-hint") ?? h);
    expect(headers.map(label).slice(0, 4)).toEqual(["State", "Run", "API cost", "Links"]);
    for (const h of headers) {
      expect(h.style.getPropertyValue("overflow")).toBe("hidden");
      expect(h.style.getPropertyValue("text-transform")).toBe("none");
    }
    const grid = row(page, 42).style.getPropertyValue("grid-template-columns");
    expect(grid).toContain(`minmax(${TITLE_MIN}px, 1fr)`);
  });
});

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
