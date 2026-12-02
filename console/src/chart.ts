/**
 * Runs per hour (#165): a bar chart of the last 24 hours, one bar per UTC hour,
 * stacked by how the runs ended. Built from the feed's `runs` with the console's
 * own panel, caption, hover card and state colors; no new design element.
 *
 * Runs that haven't ended (queued, waiting, running) aren't an outcome yet, so
 * they aren't counted. Text goes in as text nodes and styles through the CSSOM.
 */
import { append, el } from "./dom.js";
import type { Run, RunState, Runs } from "./api.js";
import { utcClock } from "./view.js";

const HOUR = 3_600_000;

export const CHART_HOURS = 24;
/** The tallest bar's height in px. */
export const CHART_HEIGHT = 96;

/** Bottom to top in each bar, with the token that colors it. */
export const OUTCOMES = [
  { state: "merged", label: "merged", color: "merged" },
  { state: "in review", label: "in review", color: "approval" },
  { state: "blocked", label: "blocked", color: "blocked" },
  { state: "failed", label: "failed", color: "failed" },
  { state: "stopped", label: "stopped", color: "stopped" },
] as const satisfies ReadonlyArray<{ state: RunState; label: string; color: string }>;

export type Outcome = (typeof OUTCOMES)[number]["state"];

export type HourBucket = {
  /** Start of the UTC hour, in ms. */
  start: number;
  counts: Record<Outcome, number>;
  total: number;
  /** Run counts by source; "this host" when the feed names none. */
  sources: Array<{ source: string; count: number }>;
};

const LOCAL = "this host";

/** 24 buckets, oldest first, the last one holding `now`. Runs outside them are dropped. */
export function hourBuckets(runs: Runs, now: number): HourBucket[] {
  const last = Math.floor(now / HOUR) * HOUR;
  const buckets: HourBucket[] = Array.from({ length: CHART_HOURS }, (_, i) => ({
    start: last - (CHART_HOURS - 1 - i) * HOUR,
    counts: { merged: 0, "in review": 0, blocked: 0, failed: 0, stopped: 0 },
    total: 0,
    sources: [],
  }));
  const bySource = buckets.map(() => new Map<string, number>());
  for (const run of runs.runs) {
    if (!OUTCOMES.some((o) => o.state === run.state)) continue;
    const at = Date.parse(run.startedAt);
    const i = Math.floor((at - buckets[0]!.start) / HOUR);
    if (!(i >= 0 && i < CHART_HOURS)) continue;
    buckets[i]!.counts[run.state as Outcome]++;
    buckets[i]!.total++;
    const source = run.source ?? runs.source ?? LOCAL;
    bySource[i]!.set(source, (bySource[i]!.get(source) ?? 0) + 1);
  }
  buckets.forEach((b, i) => {
    b.sources = [...bySource[i]!].map(([source, count]) => ({ source, count })).sort((a, c) => c.count - a.count || a.source.localeCompare(c.source));
  });
  return buckets;
}

function css<T extends HTMLElement>(node: T, props: Record<string, string>): T {
  for (const [name, value] of Object.entries(props)) node.style.setProperty(name, value);
  return node;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** What the bar says to a screen reader and in the hover card's title. */
function hourTitle(b: HourBucket): string {
  return `${utcClock(b.start)} UTC · ${plural(b.total, "run")}`;
}

/** The hover card, in the console's own `oc-hover` look. Shown on hover and focus. */
function barHover(b: HourBucket, id: string, edge: "left" | "right"): HTMLElement {
  const grid = css(el("dl", { class: "oc-hover__grid" }), { margin: "0" });
  const rows: Array<[string, string]> = [];
  for (const o of OUTCOMES) if (b.counts[o.state] > 0) rows.push([o.label, String(b.counts[o.state])]);
  rows.push(["source", b.sources.length === 0 ? "none" : b.sources.map((s) => `${s.source} ${s.count}`).join(" · ")]);
  for (const [term, value] of rows) append(grid, el("dt", {}, term), el("dd", {}, value));
  const card = el("div", { class: "oc-hover", attrs: { role: "tooltip", id } }, el("div", { class: "oc-hover__title" }, hourTitle(b)), grid);
  return css(card, edge === "left" ? { left: "0" } : { left: "auto", right: "0" });
}

let chartIds = 0;

/** The chart: a panel with a caption, 24 stacked bars and an hour axis. */
export function runsChart(runs: Runs, now: number): HTMLElement {
  const buckets = hourBuckets(runs, now);
  const max = Math.max(1, ...buckets.map((b) => b.total));
  const idBase = `oc-runs-chart-${++chartIds}`;

  const plot = css(el("div", { attrs: { "data-part": "chart-plot" } }), {
    display: "flex",
    "align-items": "flex-end",
    gap: "3px",
    height: `${CHART_HEIGHT}px`,
  });

  buckets.forEach((b, i) => {
    const stack = css(el("div", { attrs: { "data-part": "chart-stack" } }), {
      display: "flex",
      "flex-direction": "column-reverse",
      width: "100%",
      height: "100%",
      "justify-content": "flex-start",
    });
    for (const o of OUTCOMES) {
      const count = b.counts[o.state];
      if (count === 0) continue;
      const seg = el("div", { attrs: { "data-part": "chart-seg", "data-outcome": o.state, "data-count": count } });
      css(seg, { height: `${(count / max) * CHART_HEIGHT}px`, background: `var(--${o.color})`, "flex-shrink": "0" });
      append(stack, seg);
    }
    const hoverId = `${idBase}-${i}`;
    const column = el(
      "div",
      {
        class: "oc-tokenwrap",
        attrs: {
          "data-part": "chart-bar",
          "data-hour": new Date(b.start).toISOString(),
          "data-total": b.total,
          tabindex: 0,
          role: "img",
          "aria-label": `${hourTitle(b)}${b.sources.length > 0 ? `, ${b.sources.map((s) => `${s.source} ${s.count}`).join(", ")}` : ""}`,
          "aria-describedby": hoverId,
        },
      },
      stack,
      barHover(b, hoverId, i < CHART_HOURS / 2 ? "left" : "right"),
    );
    css(column, { flex: "1 1 0", "min-width": "0", height: "100%", display: "flex", "align-items": "flex-end" });
    css(stack, { height: "100%" });
    // An empty hour keeps its slot and shows a hairline on the baseline.
    if (b.total === 0) css(column, { "border-bottom": "1px solid var(--seam)" });
    append(plot, column);
  });

  const axis = css(el("div", { attrs: { "data-part": "chart-axis" } }, el("span", {}, `${utcClock(buckets[0]!.start)} UTC`), el("span", {}, "now")), {
    display: "flex",
    "justify-content": "space-between",
    "font-family": "var(--font-mono)",
    "font-size": "11px",
    color: "var(--text-3)",
  });

  const legend = css(el("div", { attrs: { "data-part": "chart-legend" } }), { display: "flex", gap: "12px", "flex-wrap": "wrap" });
  for (const o of OUTCOMES) {
    const swatch = css(el("span", {}), { display: "inline-block", width: "8px", height: "8px", background: `var(--${o.color})`, "margin-right": "4px" });
    append(legend, css(el("span", { class: "oc-cap" }, swatch, o.label.toUpperCase()), { display: "inline-flex", "align-items": "center" }));
  }

  return css(
    el("div", { class: "oc-panel", attrs: { "data-part": "runs-chart", role: "group", "aria-label": "Runs per hour, last 24 hours, by outcome" } }, el("span", { class: "oc-cap" }, "RUNS PER HOUR"), plot, axis, legend),
    { display: "flex", "flex-direction": "column", gap: "8px", padding: "14px" },
  );
}
