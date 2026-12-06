// Subscription use in the spend panel (#166): the API-equivalent label, the
// Subscription block, use by source, and a feed that lacks the new fields.
// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { checkFactory, checkRuns, checkWaiting, type Factory } from "../src/api";
import { renderDesktop, renderPager, wireHoverCards, type Snapshot } from "../src/app";
import { feedState } from "../src/view";
import { API_EQUIVALENT_NOTE, shareView, subscriptionView, usageWindowLabel, when } from "../src/view";

type Raw = { waiting: unknown; runs: unknown; factory: unknown };
const raw = import.meta.glob<Raw>("./fixtures/*.json", { eager: true, import: "default" });

function fixture(name: string): Snapshot {
  const f = JSON.parse(JSON.stringify(raw[`./fixtures/${name}.json`])) as Raw;
  return { waiting: checkWaiting(f.waiting, ""), runs: checkRuns(f.runs, ""), factory: checkFactory(f.factory, "") };
}

const at = (iso: string) => Date.parse(iso);
const text = (node: Element | null | undefined) => node?.textContent ?? "";

function render(name: string, now: string, layout: "desktop" | "pager" = "desktop", edit?: (f: Factory) => void): HTMLElement {
  const s = fixture(name);
  edit?.(s.factory);
  const t = at(now);
  const feed = feedState({ now: t, startedAt: t - 10_000, lastSuccessAt: t, generatedAt: [s.factory.generatedAt] });
  const page = layout === "desktop" ? renderDesktop(s, feed, t, undefined, "three", undefined, null, undefined, true) : renderPager(s, feed, t, undefined, undefined, null, "waiting", undefined, true);
  document.body.replaceChildren(page);
  return page;
}
const spend = (page: Element) => page.querySelector<HTMLElement>('[data-section="spend"]')!;

describe("the API-equivalent label", () => {
  it("says it on every dollar caption, with the note on hover and focus", () => {
    const page = render("working", "2026-11-24T14:20:05Z");
    const hints = [...page.querySelectorAll<HTMLElement>('[data-part="api-equivalent"]')];
    // The gauge and cost by run.
    expect(hints.map((h) => text(h.querySelector(".oc-hint")))).toEqual(["API-EQUIVALENT / TODAY", "API-EQUIVALENT BY RUN TODAY"]);
    for (const h of hints) {
      const cap = h.querySelector<HTMLElement>(".oc-hint")!;
      const card = h.querySelector<HTMLElement>('[role="tooltip"]')!;
      expect(text(card)).toBe(API_EQUIVALENT_NOTE);
      expect(card.id).not.toBe("");
      expect(cap.getAttribute("aria-describedby")).toBe(card.id);
      expect(cap.getAttribute("tabindex")).toBe("0");
    }
  });

  it("opens the note on keyboard focus and closes it on Escape", () => {
    for (const layout of ["desktop", "pager"] as const) {
      const page = render("working", "2026-11-24T14:20:05Z", layout);
      wireHoverCards(page);
      const wrap = spend(page).querySelector<HTMLElement>('[data-part="api-equivalent"]')!;
      const card = wrap.querySelector<HTMLElement>('[role="tooltip"]')!;
      wrap.dispatchEvent(new Event("focusin", { bubbles: true }));
      expect(card.classList.contains("oc-hover--open")).toBe(true);
      wrap.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      expect(card.classList.contains("oc-hover--open")).toBe(false);
    }
  });

  it("uses the exact sentence from the issue", () => {
    expect(API_EQUIVALENT_NOTE).toBe("Estimated at API prices. A subscription isn't billed per token; this shows relative use.");
  });

  it("labels the pager's spend strip too", () => {
    const page = render("working", "2026-11-24T14:20:05Z", "pager");
    expect(text(spend(page).querySelector('[data-part="api-equivalent"] .oc-hint'))).toBe("API-EQUIVALENT");
  });
});

describe("the Subscription block", () => {
  it("says no limit was hit when there's no hit", () => {
    const page = render("usage-none", "2026-11-24T14:20:05Z");
    expect(text(spend(page).querySelector('[data-part="usage-none"]'))).toBe("No usage limits hit today");
    expect(spend(page).querySelector('[data-part="usage-pause"]')).toBeNull();
  });

  it("shows the last hit's window, time and reset", () => {
    const page = render("usage-session-hit", "2026-11-24T14:20:05Z");
    expect(text(spend(page).querySelector('[data-part="usage-last-hit"]'))).toBe("Last hit: 5-hour session limit at 5:05 AM CST · resets 10:00 AM CST");
    expect(spend(page).querySelector('[data-part="usage-none"]')).toBeNull();
  });

  it("counts down while a source is paused for the usage limit", () => {
    const page = render("usage-paused", "2026-11-24T14:20:05Z");
    expect(text(spend(page).querySelector('[data-part="usage-pause"]'))).toBe("▲ paused at the usage limit · resumes in 1h 40m");
    expect(text(spend(page).querySelector('[data-part="usage-last-hit"]'))).toContain("8:10 AM CST · resets 10:00 AM CST");
    // A minute later, a minute less.
    const later = render("usage-paused", "2026-11-24T14:21:05Z");
    expect(text(later.querySelector('[data-part="usage-countdown"]'))).toBe("resumes in 1h 39m");
  });

  it("says resuming once the pause's end has passed, and until resumed with no end", () => {
    const s = fixture("usage-paused");
    expect(subscriptionView(s.factory, at("2026-11-24T16:00:30Z")).paused[0]?.countdown).toBe("resuming now");
    s.factory.pause = { ...s.factory.pause!, until: null };
    expect(subscriptionView(s.factory, at("2026-11-24T14:20:00Z")).paused[0]?.countdown).toBe("until it's resumed");
  });

  it("names each source paused for the usage limit on a combined feed", () => {
    const page = render("usage-by-source", "2026-11-24T14:20:05Z", "desktop", (f) => {
      f.sources![2]!.pause = { reason: "usage_limit", since: "2026-11-24T14:00:00Z", until: "2026-11-24T16:00:00Z", note: null, by: null };
      f.sources![0]!.pause = { reason: "operator", since: "2026-11-24T14:00:00Z", until: null, note: "x", by: null };
    });
    const lines = [...spend(page).querySelectorAll('[data-part="usage-pause"]')].map(text);
    expect(lines).toEqual(["▲ source-c paused at the usage limit · resumes in 1h 40m"]);
  });

  it("ignores a hit from before today unless a pause is still on", () => {
    const s = fixture("usage-by-source");
    expect(s.factory.usage?.lastLimitHit?.window).toBe("weekly");
    expect(subscriptionView(s.factory, at("2026-11-24T14:20:00Z")).lastHit).toBeNull();
    expect(subscriptionView(s.factory, at("2026-11-24T14:20:00Z")).paused).toEqual([]);
  });

  it("shows a weekly reset with its weekday", () => {
    const s = fixture("usage-by-source");
    s.factory.usage = { lastLimitHit: { window: "weekly", at: "2026-11-24T09:00:00Z", resetsAt: "2026-11-27T09:00:00Z" } };
    const hit = subscriptionView(s.factory, at("2026-11-24T14:20:00Z")).lastHit!;
    expect([hit.window, hit.hitText, hit.resetsText]).toEqual(["weekly", "3:00 AM CST", "Fri 3:00 AM CST"]);
  });

  it("names windows the plan has and passes others through", () => {
    expect(usageWindowLabel("session")).toBe("5-hour session");
    expect(usageWindowLabel("five_hour")).toBe("5-hour session");
    expect(usageWindowLabel("weekly")).toBe("weekly");
    expect(usageWindowLabel("seven_day_opus")).toBe("weekly");
    expect(usageWindowLabel("monthly_cap")).toBe("monthly cap");
    expect(when("2026-11-24T14:10:00Z", "2026-11-24T01:00:00Z")).toBe("Tue 8:10 AM CST");
  });

  it("is on the pager too", () => {
    const page = render("usage-paused", "2026-11-24T14:20:05Z", "pager");
    expect(text(spend(page).querySelector('[data-part="usage-countdown"]'))).toBe("resumes in 1h 40m");
  });
});

describe("use by source", () => {
  it("stacks each source's share, largest first, with a legend", () => {
    const page = render("usage-by-source", "2026-11-24T14:20:05Z");
    const block = spend(page).querySelector<HTMLElement>('[data-part="use-by-source"]')!;
    const pieces = [...block.querySelectorAll<HTMLElement>('[data-part="share-bar"] > div')];
    expect(pieces.map((p) => p.dataset.source)).toEqual(["factory", "source-b", "source-c"]);
    expect(pieces.map((p) => p.style.flexGrow)).toEqual(["0.57", "0.31", "0.12"]);
    expect([...block.querySelectorAll("li")].map((li) => text(li))).toEqual(["factory57%", "source-b31%", "source-c12%"]);
    expect(block.querySelector('[role="img"]')!.getAttribute("aria-label")).toBe("Use by source: factory 57%, source-b 31%, source-c 12%");
  });

  it("scales shares that are percentages, and drops zero shares", () => {
    const s = fixture("usage-by-source");
    s.factory.spend.shareToday = [{ source: "a", share: 50 }, { source: "b", share: 25 }, { source: "c", share: 0 }];
    expect(shareView(s.factory)).toEqual([
      { source: "a", share: 2 / 3, percent: 67 },
      { source: "b", share: 1 / 3, percent: 33 },
    ]);
    s.factory.spend.shareToday = [{ source: "a", share: 0 }];
    expect(shareView(s.factory)).toEqual([]);
  });

  it("is on the pager too", () => {
    const page = render("usage-by-source", "2026-11-24T14:20:05Z", "pager");
    expect(spend(page).querySelectorAll('[data-part="share-bar"] > div')).toHaveLength(3);
  });
});

describe("a feed without the new fields", () => {
  it("parses, and shows no limits and no share bar", () => {
    const s = fixture("working");
    expect(s.factory.usage).toBeUndefined();
    expect(s.factory.spend.shareToday).toBeUndefined();
    for (const layout of ["desktop", "pager"] as const) {
      const page = render("working", "2026-11-24T14:20:05Z", layout);
      expect(text(spend(page).querySelector('[data-part="usage-none"]'))).toBe("No usage limits hit today");
      expect(spend(page).querySelector('[data-part="use-by-source"]')).toBeNull();
    }
  });

  it("reads null or an unknown shape as absent instead of failing the feed", () => {
    const f = JSON.parse(JSON.stringify(raw["./fixtures/working.json"]!.factory));
    f.usage = null;
    f.spend.shareToday = null;
    expect(checkFactory(f, "").usage).toBeUndefined();
    f.usage = { lastLimitHit: { kind: "session" } };
    f.spend.shareToday = { factory: 1 };
    const parsed = checkFactory(f, "");
    expect(parsed.usage).toBeUndefined();
    expect(parsed.spend.shareToday).toBeUndefined();
  });

  it("still rejects a broken field that was always in the contract", () => {
    const f = JSON.parse(JSON.stringify(raw["./fixtures/working.json"]!.factory));
    f.spend.todayUsd = "a lot";
    expect(() => checkFactory(f, "")).toThrow();
  });
});
