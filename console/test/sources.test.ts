// @vitest-environment happy-dom
// The source panels, the sources the page names, and the pure rules behind
// Pause and Resume (W1-9, ADR-013), rendered against the contract's fixtures.
import { describe, expect, it } from "vitest";
import { checkFactory, checkRuns, checkWaiting } from "../src/api";
import { renderDesktop, renderPager, type Snapshot } from "../src/app";
import {
  crossSourceNote,
  feedState,
  pauseOf,
  queueAction,
  queuePanels,
  sourceFeed,
  staleSources,
  type FeedState,
  type QueuePanel,
} from "../src/view";

type Raw = { waiting: unknown; runs: unknown; factory: unknown };
const raw = import.meta.glob<Raw>("./fixtures/*.json", { eager: true, import: "default" });

function fixture(name: string, edit: (s: Snapshot) => void = () => undefined): Snapshot {
  const f = JSON.parse(JSON.stringify(raw[`./fixtures/${name}.json`])) as Raw;
  const s = { waiting: checkWaiting(f.waiting, ""), runs: checkRuns(f.runs, ""), factory: checkFactory(f.factory, "") };
  edit(s);
  return s;
}

const NOW = Date.parse("2026-11-24T14:20:05Z");
const liveFeed = (s: Snapshot): FeedState =>
  feedState({ now: NOW, startedAt: NOW - 10_000, lastSuccessAt: NOW, generatedAt: [s.factory.generatedAt] });
const lostFeed = (s: Snapshot): FeedState =>
  feedState({ now: NOW + 31_000, startedAt: NOW - 10_000, lastSuccessAt: NOW, generatedAt: [s.factory.generatedAt] });

const text = (node: Element | null | undefined) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const panels = (page: Element) => [...page.querySelectorAll<HTMLElement>('[data-part="source-panel"]')];
const panelOf = (page: Element, source: string) => panels(page).find((p) => p.dataset.source === source)!;

const desktop = (s: Snapshot, feed = liveFeed(s)) => {
  const page = renderDesktop(s, feed, NOW, undefined, "three", undefined, null, undefined, true);
  document.body.replaceChildren(page);
  return page;
};
const pager = (s: Snapshot, feed = liveFeed(s)) => {
  const page = renderPager(s, feed, NOW, undefined, undefined, null, "waiting", undefined, true);
  document.body.replaceChildren(page);
  return page;
};

describe("a panel per source on a combined feed", () => {
  for (const [name, render] of [["desktop", desktop], ["pager", pager]] as const) {
    it(`draws one panel per entry in factory.sources, in the feed's order, on the ${name}`, () => {
      const s = fixture("combined-two-sources");
      const page = render(s);
      expect(panels(page).map((p) => p.dataset.source)).toEqual(["factory", "source-b"]);
      expect(text(page.querySelector('[data-part="sources-count"]'))).toBe("2");
    });
  }

  it("gives each its own spend, slots and queue: nothing is summed", () => {
    const page = desktop(fixture("combined-two-sources"));
    const factory = panelOf(page, "factory");
    const other = panelOf(page, "source-b");
    expect(text(factory.querySelector('[data-part="source-slots"]'))).toBe("slots 1/2 · 2 queued");
    expect(text(other.querySelector('[data-part="source-slots"]'))).toBe("slots 1/2 · 2 queued");
    expect(text(factory)).toContain("$7.18");
    expect(text(other)).toContain("$5.92");
    expect(text(factory)).toContain("$75 limit");
  });

  it("shows the pause a source is under: why, who and since when", () => {
    const page = desktop(fixture("combined-two-sources"));
    const factory = panelOf(page, "factory");
    expect(text(factory.querySelector('[data-part="source-status"]'))).toBe("paused by @danjamk: Rotating the agent token");
    const block = text(factory.querySelector('[data-part="pause-block"]'));
    expect(block).toContain("Rotating the agent token");
    expect(block).toContain("@danjamk");
    expect(block).toMatch(/since \d{1,2}:05 [AP]M/);
    expect(block).toContain("until resumed");
    expect(panelOf(page, "source-b").querySelector('[data-part="pause-block"]')).toBeNull();
    expect(text(panelOf(page, "source-b").querySelector('[data-part="source-status"]'))).toBe("dispatching");
  });

  it("offers Resume on the paused source and Pause on the other", () => {
    const page = desktop(fixture("combined-two-sources"));
    expect(text(panelOf(page, "factory").querySelector("button"))).toBe("Hold to resume");
    expect(text(panelOf(page, "source-b").querySelector("button"))).toBe("Hold to pause");
  });
});

describe("each source has its own feed-lost state", () => {
  it("marks only the stale source lost, and the other stays live", () => {
    const page = desktop(fixture("combined-two-sources"));
    expect(panelOf(page, "source-b").dataset.feed).toBe("lost");
    expect(text(panelOf(page, "source-b").querySelector(".oc-feed"))).toMatch(/^FEED LOST \d\d:\d\d$/);
    expect(panelOf(page, "source-b").querySelector(".oc-degraded")).not.toBeNull();

    expect(panelOf(page, "factory").dataset.feed).toBe("live");
    expect(text(panelOf(page, "factory").querySelector(".oc-feed"))).toMatch(/^live/);
    expect(panelOf(page, "factory").querySelector(".oc-degraded")).toBeNull();
    // The page's own chip stays live too: one stale source isn't a lost feed.
    expect(text(page.querySelector(".oc-header .oc-feed"))).toMatch(/^live/);
  });

  it("marks every source lost when the page's own feed is lost", () => {
    const s = fixture("combined-two-sources");
    const page = desktop(s, lostFeed(s));
    expect(panels(page).map((p) => p.dataset.feed)).toEqual(["lost", "lost"]);
  });

  it("marks no source lost on a fresh combined feed", () => {
    const s = fixture("combined-running");
    expect(panels(desktop(s)).map((p) => p.dataset.feed)).toEqual(["live", "live", "live"]);
  });

  it("says how long a stale source has been silent, from its own generatedAt", () => {
    const s = fixture("combined-two-sources");
    const panel = queuePanels(s.factory)[1]!;
    const feed = sourceFeed(liveFeed(s), panel, NOW);
    expect(feed).toMatchObject({ state: "lost", why: "stale", lastFreshAt: Date.parse("2026-11-24T14:10:00Z"), sinceMs: NOW - Date.parse("2026-11-24T14:10:00Z") });
  });
});

describe("figures across sources name the stale source they leave out", () => {
  it("names it on the header and the spend panel", () => {
    const page = desktop(fixture("combined-two-sources"));
    expect(text(page.querySelector('.oc-header [data-part="cross-note"]'))).toBe("Leaves out source-b (feed lost)");
    expect(text(page.querySelector('[data-section="spend"] [data-part="cross-note"]'))).toBe("Leaves out source-b (feed lost)");
  });

  it("names it on the pager's spend panel", () => {
    const page = pager(fixture("combined-two-sources"));
    expect(text(page.querySelector('[data-section="spend"] [data-part="cross-note"]'))).toBe("Leaves out source-b (feed lost)");
  });

  it("names every stale source, and none when all are fresh", () => {
    const s = fixture("combined-two-sources", (x) => x.factory.sources!.forEach((p) => (p.stale = true)));
    expect(staleSources(s.factory)).toEqual(["factory", "source-b"]);
    expect(crossSourceNote(s.factory)).toBe("Leaves out factory, source-b (feed lost)");
    expect(crossSourceNote(fixture("combined-running").factory)).toBeNull();
    expect(crossSourceNote(fixture("working").factory)).toBeNull();
    expect(desktop(fixture("combined-running")).querySelector('[data-part="cross-note"]')).toBeNull();
  });
});

describe("waiting items and runs show their source", () => {
  it("names the source on each run card, desktop and pager", () => {
    const s = fixture("combined-two-sources");
    for (const page of [desktop(s), pager(s)]) {
      const sources = new Map(s.runs.runs.map((r) => [r.id, r.source]));
      for (const row of page.querySelectorAll<HTMLElement>("[data-run]")) {
        expect(text(row.querySelector('[data-part="reference"]'))).toMatch(new RegExp(`^${sources.get(row.dataset.run!)} · `));
      }
      expect(page.querySelectorAll("[data-run] [data-part=reference]").length).toBeGreaterThan(0);
    }
  });

  it("names the source on each waiting card", () => {
    const s = fixture("combined-two-sources", (x) => {
      const w = fixture("working").waiting.items[0]!;
      x.waiting.items = [{ ...w, source: "source-b" }];
    });
    for (const page of [desktop(s), pager(s)]) {
      expect(text(page.querySelector('[data-part="waiting-card"] [data-part="reference"]'))).toMatch(/^source-b · /);
    }
  });

  it("names no source on a single-source feed", () => {
    const s = fixture("controls-single-source");
    const page = desktop(s);
    expect(page.querySelector('[data-run] [data-part="source"]')).toBeNull();
    expect(text(page.querySelector('[data-part="waiting-card"] [data-part="reference"]'))).not.toMatch(/^factory/);
  });
});

describe("a single-source feed with controls", () => {
  it("has one compact panel named for its source: status and the hold, no second gauge", () => {
    const page = desktop(fixture("controls-single-source"));
    expect(panels(page)).toHaveLength(1);
    expect(text(page.querySelector('[data-part="source-name"]'))).toBe("factory");
    expect(text(page.querySelector('[data-section="sources"] h2'))).toBe("Queue");
    expect(page.querySelector('[data-part="source-slots"]')).toBeNull();
    expect(page.querySelector('[data-section="sources"] .oc-gauge-strip')).toBeNull();
    expect(text(page.querySelector('[data-part="source-status"]'))).toBe("dispatching");
  });

  it("has no panel when the feed offers no controls", () => {
    for (const name of ["working", "paused-operator", "idle-empty-queue"]) {
      expect(panels(desktop(fixture(name))), name).toHaveLength(0);
      expect(queuePanels(fixture(name).factory), name).toEqual([]);
    }
  });
});

describe("the rules for Pause and Resume", () => {
  const panel = (edit: Partial<QueuePanel> = {}): QueuePanel => ({ ...queuePanels(fixture("combined-two-sources").factory)[1]!, stale: false, pause: null, ...edit });
  const operator = { reason: "operator", since: "2026-11-24T14:05:00Z", until: null, note: "x", by: "danjamk" } as const;

  it("offers Pause while running, Resume under the operator's pause, and neither otherwise", () => {
    expect(queueAction(panel(), false)).toEqual({ kind: "pause", blocked: null });
    expect(queueAction(panel({ pause: operator }), false)).toEqual({ kind: "resume", blocked: null });
    expect(queueAction(panel({ pause: { ...operator, reason: "spend" } }), false).kind).toBeNull();
    expect(queueAction(panel({ pause: { ...operator, reason: "usage_limit" } }), false).kind).toBeNull();
  });

  it("follows the routes `controls` says exist", () => {
    expect(queueAction(panel({ controls: { pause: false, resume: true } }), false).kind).toBeNull();
    expect(queueAction(panel({ pause: operator, controls: { pause: true, resume: false } }), false).kind).toBeNull();
  });

  it("blocks Resume, never Pause, on a stale source or a lost feed", () => {
    expect(queueAction(panel({ pause: operator, stale: true }), false)).toEqual({ kind: "resume", blocked: "Resume waits for a fresh feed" });
    expect(queueAction(panel({ pause: operator }), true).blocked).toBe("Resume waits for a fresh feed");
    expect(queueAction(panel({ stale: true }), true)).toEqual({ kind: "pause", blocked: null });
  });

  it("reads a source's pause from its entry, and the factory's on a single-source feed", () => {
    const combined = fixture("combined-two-sources").factory;
    expect(pauseOf(combined, "factory")?.by).toBe("danjamk");
    expect(pauseOf(combined, "source-b")).toBeNull();
    expect(pauseOf(combined, "gone")).toBeNull();
    expect(pauseOf(fixture("paused-operator").factory, null)?.by).toBe("danjamk");
  });

  it("keeps one source's state off another: a stale source leaves the others as the page is", () => {
    const s = fixture("combined-two-sources");
    const feed = liveFeed(s);
    const [fresh, old] = queuePanels(s.factory);
    expect(sourceFeed(feed, fresh!, NOW)).toBe(feed);
    expect(sourceFeed(feed, old!, NOW).state).toBe("lost");
    const connecting: FeedState = { state: "connecting" };
    expect(sourceFeed(connecting, fresh!, NOW)).toBe(connecting);
  });
});
