// @vitest-environment happy-dom
// The runs-per-hour chart (#165), rendered from a fixture with runs in three hours and three outcomes.
import { describe, expect, it } from "vitest";
import { checkRuns, type Runs } from "../src/api";
import { wireHoverCards } from "../src/app";
import { CHART_HEIGHT, CHART_HOURS, hourBuckets, runsChart } from "../src/chart";

type Raw = { runs: { runs: Array<Record<string, unknown>> } };
const raw = import.meta.glob<Raw>("./fixtures/working.json", { eager: true, import: "default" });
const base = raw["./fixtures/working.json"]!.runs.runs[0]!;

const NOW = Date.parse("2026-11-24T14:20:00Z");

function run(id: string, state: string, startedAt: string, source?: string) {
  return { ...JSON.parse(JSON.stringify(base)), id, state, startedAt, ...(source ? { source } : {}) };
}

/** 2 merged and 1 failed at 12:xx, 1 merged at 13:xx, 3 in review (one from source-b) at 14:xx. Running and old runs don't count. */
const fixture: Runs = checkRuns(
  {
    source: "factory",
    host: null,
    generatedAt: "2026-11-24T14:20:00Z",
    operator: { email: "o@example.com", login: "o" },
    runs: [
      run("a", "merged", "2026-11-24T12:05:00Z"),
      run("b", "merged", "2026-11-24T12:40:00Z"),
      run("c", "failed", "2026-11-24T12:50:00Z"),
      run("d", "merged", "2026-11-24T13:10:00Z"),
      run("e", "in review", "2026-11-24T14:01:00Z"),
      run("f", "in review", "2026-11-24T14:02:00Z"),
      run("g", "in review", "2026-11-24T14:03:00Z", "source-b"),
      run("h", "running", "2026-11-24T14:10:00Z"),
      run("i", "merged", "2026-11-23T10:00:00Z"),
    ],
  },
  "",
);

const bars = (root: Element) => [...root.querySelectorAll<HTMLElement>("[data-part=chart-bar]")];
const px = (node: Element) => Number.parseFloat((node as HTMLElement).style.getPropertyValue("height"));
const segs = (bar: Element) => [...bar.querySelectorAll<HTMLElement>("[data-part=chart-seg]")].map((s) => [s.dataset.outcome, px(s)] as const);

describe("runs chart", () => {
  const chart = runsChart(fixture, NOW);
  document.body.replaceChildren(chart);

  it("has 24 hourly bars, oldest first, ending in the current hour", () => {
    const b = bars(chart);
    expect(b).toHaveLength(CHART_HOURS);
    expect(b[23]!.dataset.hour).toBe("2026-11-24T14:00:00.000Z");
    expect(b[0]!.dataset.hour).toBe("2026-11-23T15:00:00.000Z");
  });

  it("sizes each segment by count against the busiest hour", () => {
    const b = bars(chart);
    const unit = CHART_HEIGHT / 3;
    expect(segs(b[21]!)).toEqual([["merged", 2 * unit], ["failed", unit]]);
    expect(segs(b[22]!)).toEqual([["merged", unit]]);
    expect(segs(b[23]!)).toEqual([["in review", 3 * unit]]);
    expect(b.map((x) => x.dataset.total).join("")).toBe("0".repeat(21) + "313");
  });

  it("leaves the other 21 hours empty", () => {
    const empty = bars(chart).filter((x) => x.dataset.total === "0");
    expect(empty).toHaveLength(21);
    for (const x of empty) expect(segs(x)).toEqual([]);
  });

  it("shows the source on hover and focus", () => {
    const last = bars(chart)[23]!;
    expect(last.getAttribute("tabindex")).toBe("0");
    const card = last.querySelector("[role=tooltip]")!;
    expect(last.getAttribute("aria-describedby")).toBe(card.id);
    expect(card.textContent).toContain("source");
    expect(card.textContent).toContain("factory 2 · source-b 1");
    expect(last.getAttribute("aria-label")).toBe("8:00 AM CST · 3 runs, factory 2, source-b 1");
  });

  it("counts only ended runs inside the window", () => {
    expect(hourBuckets(fixture, NOW).reduce((n, b) => n + b.total, 0)).toBe(7);
  });

  it("draws an empty chart for no runs", () => {
    const none = runsChart({ ...fixture, runs: [] }, NOW);
    expect(bars(none)).toHaveLength(CHART_HOURS);
    expect(none.querySelectorAll("[data-part=chart-seg]")).toHaveLength(0);
  });

  it("keeps a right-half card inside the window when wired", () => {
    const c = runsChart(fixture, NOW);
    document.body.replaceChildren(c);
    wireHoverCards(c);
    const last = bars(c)[23]!;
    const card = last.querySelector<HTMLElement>(".oc-hover")!;
    last.dispatchEvent(new Event("mouseenter"));
    expect(card.style.left).toBe("auto");
    expect(card.style.right).not.toBe("");
    last.dispatchEvent(new Event("mouseleave"));
  });
});
