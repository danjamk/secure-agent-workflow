// @vitest-environment happy-dom
// The history page (plan C-6): the route and its check, the six tiles and their
// 14-day shape, scope and range, and the page and router in happy-dom.
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, checkHistory, getHistory, type Fetch, type HistoryRow } from "../src/api";
import { startApp, startRouter } from "../src/app";
import { renderHistory, startHistory } from "../src/history";
import {
  DEFAULT_RANGE,
  dayList,
  daysToFetch,
  endDay,
  historyHash,
  historyView,
  isHistoryHash,
  parseHistoryHash,
  rowsInScope,
  tiles,
} from "../src/history-model";
import { ALL, type ScopeChip } from "../src/scope";

const NOW = Date.parse("2026-12-05T10:00:00Z");
const END = "2026-12-05";

const ALL_CHIP: ScopeChip = { key: ALL, label: "All", repos: null };
const FACTORY_CHIP: ScopeChip = { key: "factory", label: "Factory", repos: ["secure-agent-workflow"] };

function row(day: string, fields: Partial<HistoryRow> = {}): HistoryRow {
  return { source: "factory", day, runs: 0, costUsd: 0, interrupted: 0, failed: 0, merged: 0, costPerMergedUsd: null, ...fields };
}

/** One row per day for `count` days ending at END, each built by `make(i)` (0 is the oldest). */
function days(count: number, make: (i: number) => Partial<HistoryRow>): HistoryRow[] {
  return dayList(END, count).map((day, i) => row(day, make(i)));
}

const tile = (rows: HistoryRow[], key: string, range: 7 | 30 | 90 = 30) => tiles(rows, range, END).find((t) => t.key === key)!;

describe("the history route", () => {
  it("asks for the days relative to the page, and never fewer than the shape needs", async () => {
    const calls: string[] = [];
    const fetch: Fetch = async (url) => {
      calls.push(url);
      return new Response(JSON.stringify({ source: null, generatedAt: "2026-12-05T10:00:00Z", days: 14, rows: [] }), { status: 200, headers: { "Content-Type": "text/plain" } });
    };
    await getHistory(daysToFetch(7), fetch);
    await getHistory(daysToFetch(90), fetch);
    expect(calls).toEqual(["api/history?days=14", "api/history?days=90"]);
  });

  it("throws an ApiError with status 404 when the feed keeps no history", async () => {
    const error = await getHistory(30, async () => new Response("no", { status: 404 })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(404);
  });

  it("reads a Phase 1 row, with none of the Phase 2 fields", () => {
    const body = { source: "factory", generatedAt: "2026-12-05T10:00:00Z", days: 7, rows: [row("2026-12-04", { runs: 3, merged: 2, costUsd: 6, costPerMergedUsd: 3 })] };
    expect(checkHistory(body, "").rows[0]).toEqual(body.rows[0]);
  });

  it("keeps the Phase 2 fields, and reads a malformed one as absent", () => {
    const full = row("2026-12-04", { repo: "secure-agent-workflow", firstPassMerged: 1, startToMergeMedianSec: 600, waitMedianSec: 300, waitTotalSec: 900 });
    const body = { source: null, generatedAt: "2026-12-05T10:00:00Z", days: 7, note: "ok", rows: [full, { ...full, day: "2026-12-03", waitMedianSec: "soon", firstPassMerged: -1 }] };
    const parsed = checkHistory(body, "");
    expect(parsed.rows[0]).toEqual(full);
    expect(parsed.rows[1]!.waitMedianSec).toBeUndefined();
    expect(parsed.rows[1]!.firstPassMerged).toBeUndefined();
    expect(parsed.note).toBe("ok");
  });

  it("keeps a null median as null, so a day with no merges differs from a feed that doesn't send it", () => {
    const nulls = row("2026-12-04", { startToMergeMedianSec: null, waitMedianSec: null });
    const parsed = checkHistory({ source: null, generatedAt: "2026-12-05T10:00:00Z", days: 7, rows: [nulls, row("2026-12-03")] }, "");
    expect(parsed.rows[0]!.startToMergeMedianSec).toBeNull();
    expect(parsed.rows[0]!.waitMedianSec).toBeNull();
    expect(parsed.rows[1]!.startToMergeMedianSec).toBeUndefined();
  });

  it("still rejects a row without its Phase 1 fields", () => {
    expect(() => checkHistory({ source: null, generatedAt: "2026-12-05T10:00:00Z", days: 7, rows: [{ day: "2026-12-04" }] }, "")).toThrow(/rows\[0\]/);
    expect(() => checkHistory({ source: null, generatedAt: "2026-12-05T10:00:00Z", days: 7, rows: [row("yesterday")] }, "")).toThrow(/date/);
  });
});

describe("the hash", () => {
  it("names the page, a scope and a range", () => {
    expect(isHistoryHash("#history")).toBe(true);
    expect(isHistoryHash("#history?days=7")).toBe(true);
    expect(isHistoryHash("#historyx")).toBe(false);
    expect(isHistoryHash("")).toBe(false);
    expect(parseHistoryHash("#history")).toEqual({ scope: null, range: DEFAULT_RANGE });
    expect(parseHistoryHash("#history?scope=factory&days=90")).toEqual({ scope: "factory", range: 90 });
    expect(parseHistoryHash("#history?days=12")).toEqual({ scope: null, range: DEFAULT_RANGE });
  });

  it("round-trips, leaving the defaults out", () => {
    expect(historyHash({})).toBe("#history");
    expect(historyHash({ scope: null, range: 30 })).toBe("#history");
    expect(historyHash({ scope: "a b", range: 7 })).toBe("#history?scope=a+b&days=7");
    expect(parseHistoryHash(historyHash({ scope: "a b", range: 7 }))).toEqual({ scope: "a b", range: 7 });
  });
});

describe("days", () => {
  it("counts back from the end day, oldest first", () => {
    expect(dayList("2026-03-02", 3)).toEqual(["2026-02-28", "2026-03-01", "2026-03-02"]);
    expect(dayList(END, 14)).toHaveLength(14);
  });
});

describe("the tiles", () => {
  it("are the six, in the plan's order", () => {
    expect(tiles([], 30, END).map((t) => t.label)).toEqual([
      "Merged per day",
      "Runs per day",
      "Start to merge",
      "Waiting on the operator",
      "First-pass merges",
      "Spend per merge",
    ]);
  });

  it("each hold the last 14 days, whatever the range", () => {
    for (const range of [7, 30, 90] as const) {
      for (const t of tiles([], range, END)) expect(t.points.map((p) => p.day)).toEqual(dayList(END, 14));
    }
  });

  it("average merged and runs over the range, and shape them by day", () => {
    const rows = days(14, (i) => ({ runs: i % 2 === 0 ? 4 : 2, merged: i === 13 ? 7 : 0 }));
    const merged = tile(rows, "merged", 7);
    expect(merged.headline).toBe("1 a day");
    expect(merged.detail).toBe("7 merged in 7 days");
    expect(merged.points.at(-1)).toMatchObject({ day: END, value: 7 });
    expect(merged.points[0]!.value).toBe(0);
    const runs = tile(rows, "runs", 7);
    expect(runs.shape).toBe("bars");
    expect(runs.headline).toBe("2.9 a day"); // days 7..13: 2 4 2 4 2 4 2 = 20 runs in 7 days
    expect(runs.points).toHaveLength(14);
  });

  it("take the headline from the range and the shape from the last 14 days", () => {
    // 30 days: merges only in the first 16 days, none in the 14 the shape shows.
    const rows = days(30, (i) => ({ merged: i < 16 ? 3 : 0 }));
    const t = tile(rows, "merged", 30);
    expect(t.detail).toBe("48 merged in 30 days");
    expect(t.points.every((p) => p.value === 0)).toBe(true);
  });

  it("show spend per merge as cost over merges, with a gap on a day with none", () => {
    const rows = [row("2026-12-05", { merged: 2, costUsd: 9 }), row("2026-12-04", { merged: 0, costUsd: 5 }), row("2026-12-03", { merged: 1, costUsd: 3 })];
    const t = tile(rows, "spendPerMerge", 7);
    expect(t.headline).toBe("$5.67"); // 17 / 3
    expect(t.detail).toBe("$17.00 over 3 merges");
    expect(t.points.at(-1)!.value).toBe(4.5);
    expect(t.points.at(-2)!.value).toBeNull(); // 12-04: no merges
    expect(t.points.at(-2)!.text).toBe("2026-12-04: no merges");
    expect(tile([], "spendPerMerge").headline).toBe("—");
  });

  it("say waiting time isn't available yet when no row carries it", () => {
    const rows = days(30, () => ({ runs: 2, merged: 1, costUsd: 4, costPerMergedUsd: 4 }));
    const t = tile(rows, "waiting");
    expect(t.available).toBe(false);
    expect(t.headline).toBe("Not available yet");
    expect(t.detail).toMatch(/doesn't send waiting time yet/);
    // The tiles that don't need it are unaffected.
    expect(tile(rows, "merged").available).toBe(true);
  });

  it("show waiting time as the median of the day medians, with the total", () => {
    const rows = [
      row("2026-12-05", { waitMedianSec: 3600, waitTotalSec: 7200 }),
      row("2026-12-04", { waitMedianSec: 1200, waitTotalSec: 1200 }),
      row("2026-12-03", { waitMedianSec: 600, waitTotalSec: 3000 }),
    ];
    const t = tile(rows, "waiting");
    expect(t.available).toBe(true);
    expect(t.headline).toBe("20m");
    expect(t.detail).toBe("Median of each day's median · 3h 10m in all");
    expect(t.points.at(-1)).toMatchObject({ value: 3600, text: "2026-12-05: 1h 0m" });
  });

  it("show — rather than not available when the feed sends null medians", () => {
    const rows = [row("2026-12-05", { startToMergeMedianSec: null, waitMedianSec: null })];
    for (const key of ["startToMerge", "waiting"] as const) {
      const t = tile(rows, key);
      expect(t.available).toBe(true);
      expect(t.headline).toBe("—");
    }
  });

  it("show start to merge, and first-pass merges as a share of the merges that carry the count", () => {
    const rows = [
      row("2026-12-05", { merged: 4, firstPassMerged: 3, startToMergeMedianSec: 5400 }),
      row("2026-12-04", { merged: 4, firstPassMerged: 1, startToMergeMedianSec: 3600 }),
      row("2026-12-03", { merged: 10 }), // no first-pass count: left out of the share
    ];
    expect(tile(rows, "startToMerge").headline).toBe("1h 15m");
    const first = tile(rows, "firstPass");
    expect(first.headline).toBe("50%");
    expect(first.detail).toBe("4 of 8 merges needed no send-back");
    expect(first.points.at(-1)!.value).toBe(0.75);
  });

  it("say first-pass merges aren't available when no row has the count, and show — for none merged", () => {
    expect(tile(days(5, () => ({ merged: 2 })), "firstPass").headline).toBe("Not available yet");
    const none = tile([row("2026-12-05", { merged: 0, firstPassMerged: 0 })], "firstPass");
    expect(none.available).toBe(true);
    expect(none.headline).toBe("—");
  });

  it("count a first-pass figure above the merges as all of them", () => {
    expect(tile([row("2026-12-05", { merged: 2, firstPassMerged: 5 })], "firstPass").headline).toBe("100%");
  });

  it("ignore rows outside the window", () => {
    const rows = [row("2026-11-01", { merged: 100 }), row("2026-12-05", { merged: 2 })];
    expect(tile(rows, "merged", 7).detail).toBe("2 merged in 7 days");
    expect(tile(rows, "merged", 90).detail).toBe("102 merged in 90 days");
  });

  it("add the rows of several sources on one day", () => {
    const rows = [row("2026-12-05", { source: "a", merged: 1, costUsd: 2 }), row("2026-12-05", { source: "b", merged: 3, costUsd: 6 })];
    expect(tile(rows, "merged", 7).points.at(-1)!.value).toBe(4);
    expect(tile(rows, "spendPerMerge", 7).points.at(-1)!.value).toBe(2);
  });
});

describe("scope", () => {
  const rows = [
    row("2026-12-05", { repo: "secure-agent-workflow", merged: 2 }),
    row("2026-12-05", { repo: "owner/reference-build", merged: 5 }),
    row("2026-12-05", { merged: 9 }), // a row with no repo, in a feed that splits by repo
  ];

  it("keeps every row for All", () => {
    expect(rowsInScope(rows, ALL_CHIP).rows).toHaveLength(3);
  });

  it("filters by repo, ignoring an owner prefix, and drops a row it can't place", () => {
    expect(rowsInScope(rows, FACTORY_CHIP).rows.map((r) => r.merged)).toEqual([2]);
    expect(rowsInScope(rows, { key: "ref", label: "Ref", repos: ["reference-build"] }).rows.map((r) => r.merged)).toEqual([5]);
  });

  it("can't scope a feed that doesn't split by repo, and says so", () => {
    const plain = [row("2026-12-05", { merged: 4 })];
    expect(rowsInScope(plain, FACTORY_CHIP)).toEqual({ rows: plain, split: false });
    const view = historyView({ source: null, generatedAt: "2026-12-05T10:00:00Z", days: 30, rows: plain }, FACTORY_CHIP, 30, NOW);
    expect(view.note).toMatch(/isn't split by repo/);
    expect(historyView({ source: null, generatedAt: "2026-12-05T10:00:00Z", days: 30, rows: plain }, ALL_CHIP, 30, NOW).note).toBeNull();
  });

  it("is empty after a pause longer than the range, not a window from before it", () => {
    const history = { source: null, generatedAt: "2026-12-15T10:00:00Z", days: 30, rows: [row("2026-12-01", { merged: 3 })] };
    const view = historyView(history, ALL_CHIP, 7, Date.parse("2026-12-15T18:00:00Z"));
    expect(view.empty).toBe(true);
  });

  it("is empty when nothing is in the scope and range, and passes the feed's note on", () => {
    const history = { source: null, generatedAt: "2026-12-05T10:00:00Z", days: 30, rows: [], note: "no history logs yet" };
    const view = historyView(history, ALL_CHIP, 30, NOW);
    expect(view.empty).toBe(true);
    expect(view.note).toBe("no history logs yet");
    expect(view.tiles).toHaveLength(6);
  });

  it("ends the window at a row later than today in UTC, so a host ahead of UTC keeps its newest day", () => {
    const history = { source: null, generatedAt: "2026-12-05T23:00:00Z", days: 14, rows: [row("2026-12-06", { merged: 3 })] };
    const merged = historyView(history, ALL_CHIP, 7, NOW).tiles[0]!;
    expect(merged.points.at(-1)).toMatchObject({ day: "2026-12-06", value: 3 });
  });
});

// ---- The page ---------------------------------------------------------------

const text = (node: Element | null) => (node?.textContent ?? "").replace(/\s+/g, " ").trim();

const historyOf = (rows: HistoryRow[]) => ({ source: null, generatedAt: "2026-12-05T10:00:00Z", days: 90, rows });

describe("renderHistory", () => {
  const chips = [ALL_CHIP, FACTORY_CHIP, { key: "ref", label: "Reference build", repos: ["reference-build"] }];
  const rows = days(30, (i) => ({ repo: "secure-agent-workflow", runs: 3, merged: i % 3 === 0 ? 1 : 0, costUsd: 3, waitMedianSec: 600, waitTotalSec: 1200 }));
  const ready = { kind: "ready", history: historyOf(rows) } as const;

  it("shows the chips, the three ranges with the chosen ones pressed, and six tiles", () => {
    const page = renderHistory({ chips, scope: "factory", range: 7, state: ready, now: NOW });
    const scope = page.querySelectorAll('[data-part="scope"] button');
    expect([...scope].map((b) => [text(b), b.getAttribute("aria-pressed")])).toEqual([
      ["All", "false"],
      ["Factory", "true"],
      ["Reference build", "false"],
    ]);
    const range = page.querySelectorAll('[data-part="range"] button');
    expect([...range].map((b) => [text(b), b.getAttribute("aria-pressed")])).toEqual([
      ["7 days", "true"],
      ["30 days", "false"],
      ["90 days", "false"],
    ]);
    expect(page.querySelectorAll('[data-part="tile"]')).toHaveLength(6);
    expect(page.querySelector('[data-part="back"]')?.getAttribute("href")).toBe("#");
  });

  it("shows All when the scope names no chip, and no chip row for a single scope", () => {
    const page = renderHistory({ chips, scope: "gone", range: 30, state: ready, now: NOW });
    expect(page.querySelector('[data-scope="all"]')?.getAttribute("aria-pressed")).toBe("true");
    const single = renderHistory({ chips: [ALL_CHIP], scope: null, range: 30, state: ready, now: NOW });
    expect(single.querySelector('[data-part="scope"]')).toBeNull();
    expect(single.querySelector('[data-part="range"]')).not.toBeNull();
  });

  it("draws a bar chart for runs and a line for the other tiles, 14 days each", () => {
    const page = renderHistory({ chips, scope: null, range: 30, state: ready, now: NOW });
    const runs = page.querySelector('[data-tile="runs"] [data-part="shape"]')!;
    expect(runs.getAttribute("data-shape")).toBe("bars");
    expect(runs.querySelectorAll("rect[data-day]")).toHaveLength(14);
    expect(runs.getAttribute("aria-label")).toMatch(/^Runs per day, last 14 days: 2026-11-22: 3 runs; /);
    const merged = page.querySelector('[data-tile="merged"] [data-part="shape"]')!;
    expect(merged.getAttribute("data-shape")).toBe("line");
    expect(merged.querySelectorAll("circle[data-day]")).toHaveLength(14);
    expect(merged.querySelector('path[data-part="line"]')).not.toBeNull();
  });

  it("breaks the line where a day has no value", () => {
    const sparse = [row("2026-12-05", { merged: 1, costUsd: 2 }), row("2026-12-03", { merged: 1, costUsd: 2 }), row("2026-12-02", { merged: 1, costUsd: 2 })];
    const page = renderHistory({ chips, scope: null, range: 30, state: { kind: "ready", history: historyOf(sparse) }, now: NOW });
    const line = page.querySelector('[data-tile="spendPerMerge"] [data-part="shape"]')!;
    expect(line.querySelectorAll('path[data-part="line"]')).toHaveLength(1); // 12-02 to 12-03; 12-05 is a lone dot
    expect(line.querySelectorAll("circle[data-day]")).toHaveLength(3);
  });

  it("says a tile isn't available yet and draws no shape for it", () => {
    const plain = days(14, () => ({ runs: 1, merged: 1, costUsd: 1 }));
    const page = renderHistory({ chips, scope: null, range: 30, state: { kind: "ready", history: historyOf(plain) }, now: NOW });
    const waiting = page.querySelector('[data-tile="waiting"]')!;
    expect(waiting.getAttribute("data-available")).toBe("false");
    expect(text(waiting.querySelector('[data-part="headline"]'))).toBe("Not available yet");
    expect(waiting.querySelector('[data-part="shape"]')).toBeNull();
    expect(page.querySelector('[data-tile="merged"] [data-part="shape"]')).not.toBeNull();
  });

  it("says so for a feed with no history, a failure and a load in flight", () => {
    const render = (state: Parameters<typeof renderHistory>[0]["state"]) => renderHistory({ chips, scope: null, range: 30, state, now: NOW });
    expect(text(render({ kind: "none" }).querySelector('[data-part="none"]'))).toBe("This feed keeps no history.");
    expect(render({ kind: "none" }).querySelector('[data-part="tiles"]')).toBeNull();
    expect(render({ kind: "error" }).querySelector('[data-part="retry"]')).not.toBeNull();
    expect(text(render({ kind: "loading" }).querySelector('[data-part="loading"]'))).toBe("Loading history…");
    // The chips and ranges stay in each.
    expect(render({ kind: "none" }).querySelectorAll('[data-part="range"] button')).toHaveLength(3);
  });

  it("says when the scope and range hold nothing, and keeps the tiles", () => {
    const page = renderHistory({ chips, scope: null, range: 7, state: { kind: "ready", history: historyOf([]) }, now: NOW });
    expect(text(page.querySelector('[data-part="empty"]'))).toBe("No runs in this scope and range.");
    expect(page.querySelectorAll('[data-part="tile"]')).toHaveLength(6);
  });

  it("renders agent-written text as text, never markup", () => {
    const page = renderHistory({ chips, scope: null, range: 30, state: { kind: "ready", history: { ...historyOf(rows), note: "<img src=x onerror=alert(1)>" } }, now: NOW });
    expect(page.querySelector("img")).toBeNull();
    expect(text(page.querySelector('[data-part="note"]'))).toBe("<img src=x onerror=alert(1)>");
  });
});

// ---- The shell --------------------------------------------------------------

const factory = {
  source: null,
  host: null,
  generatedAt: "2026-12-05T10:00:00Z",
  operator: { email: "o@example.com", login: "operator" },
  spend: { todayUsd: 0, limitUsd: 75, paused: false, resetsAt: "2026-12-06T00:00:00Z", hourly: null },
  slots: { used: 0, cap: 3 },
  queued: 0,
  queuedBehindSpend: 0,
  milestones: [],
  mergedToday: 0,
  pause: null,
  queue: [],
  stopAvailable: false,
  controls: { pause: false, resume: false },
  sources: null,
  projects: [
    { key: "factory", label: "Factory", repos: ["secure-agent-workflow"] },
    { key: "ref", label: "Reference build", repos: ["reference-build"] },
  ],
};
const feeds: Record<string, unknown> = {
  "api/waiting": { source: null, host: null, generatedAt: "2026-12-05T10:00:00Z", operator: factory.operator, items: [] },
  "api/runs": { source: null, host: null, generatedAt: "2026-12-05T10:00:00Z", operator: factory.operator, runs: [] },
  "api/factory": factory,
};

function net(history: unknown | "404" | "down") {
  const calls: string[] = [];
  const fetch: Fetch = async (url) => {
    if (!url.startsWith("api/")) return new Response("not found", { status: 404 });
    calls.push(url);
    if (url.startsWith("api/history")) {
      if (history === "404") return new Response("not found", { status: 404 });
      if (history === "down") throw new TypeError("network down");
      return new Response(JSON.stringify(history), { status: 200, headers: { "Content-Type": "text/plain" } });
    }
    const body = feeds[url];
    return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response("not found", { status: 404 });
  };
  return { fetch, calls };
}

describe("endDay", () => {
  it("ends on the newest row's day when this machine is under a day ahead", () => {
    // 2026-12-06T10:00Z is the early morning of the 6th in Chicago; the feed's newest day is the 5th.
    const ahead = Date.parse("2026-12-06T10:00:00Z");
    expect(endDay([row("2026-12-04"), row("2026-12-05")], ahead)).toBe("2026-12-05");
  });

  it("does not stay on an old newest row after a pause in runs", () => {
    // Today is the 15th in Chicago; the newest row is the 5th.
    const later = Date.parse("2026-12-15T18:00:00Z");
    expect(endDay([row("2026-12-04"), row("2026-12-05")], later)).toBe("2026-12-14");
  });

  it("takes a newer row from a feed ahead of this machine", () => {
    expect(endDay([row("2026-12-07")], NOW)).toBe("2026-12-07");
  });

  it("falls back to this machine's local date with no rows", () => {
    const evening = Date.parse("2026-12-06T02:00:00Z"); // the evening of the 5th in Chicago
    expect(endDay([], evening)).toBe("2026-12-05");
  });
});

describe("the cockpit's screen-size listeners", () => {
  it("are removed when it stops, so a page swap leaves none behind", () => {
    const root = document.createElement("div");
    const added: Array<() => void> = [];
    const removed: Array<() => void> = [];
    const query = {
      matches: false,
      addEventListener: (_t: "change", l: () => void) => void added.push(l),
      removeEventListener: (_t: "change", l: () => void) => void removed.push(l),
    };
    const app = startApp({ root, fetch: net(historyOf([])).fetch, matchMedia: () => query });
    expect(added).toHaveLength(2);
    app.stop();
    expect(removed).toEqual(added);
  });
});

describe("startHistory", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  async function boot(history: unknown | "404" | "down", hash = "#history") {
    vi.useFakeTimers({ now: NOW });
    const root = document.createElement("div");
    document.body.appendChild(root);
    const where = { hash };
    const n = net(history);
    const app = startHistory({ root, fetch: n.fetch, location: where, now: () => Date.now() });
    await vi.advanceTimersByTimeAsync(0);
    return { root, where, n, app };
  }

  const rows = days(30, (i) => ({ repo: i % 2 ? "secure-agent-workflow" : "reference-build", merged: 1, runs: 2, costUsd: 2 }));

  it("fetches the history and the feeds the chips come from, relative to the page", async () => {
    const { root, n, app } = await boot(historyOf(rows));
    expect([...n.calls].sort()).toEqual(["api/factory", "api/history?days=30", "api/runs", "api/waiting"]);
    expect([...root.querySelectorAll('[data-part="scope"] button')].map(text)).toEqual(["All", "Factory", "Reference build"]);
    expect(root.querySelectorAll('[data-part="tile"]')).toHaveLength(6);
    app.stop();
  });

  it("reads the scope and range from the hash", async () => {
    const { root, n, app } = await boot(historyOf(rows), "#history?scope=ref&days=7");
    expect(n.calls).toContain("api/history?days=14");
    expect(root.querySelector('[data-scope="ref"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(root.querySelector('[data-range="7"]')?.getAttribute("aria-pressed")).toBe("true");
    // Only the reference build's rows: 7 days, one merge on the days it has rows (every other day).
    const merged = text(root.querySelector('[data-tile="merged"] [data-part="detail"]'));
    expect(merged).toBe("3 merged in 7 days");
    app.stop();
  });

  it("changes the hash on a chip or range click, redraws without another fetch, and fetches when the range needs more days", async () => {
    const { root, where, n, app } = await boot(historyOf(rows));
    const before = n.calls.length;
    const chip = root.querySelector<HTMLElement>('[data-scope="factory"]')!;
    chip.focus();
    chip.click();
    expect(where.hash).toBe("#history?scope=factory");
    window.dispatchEvent(new Event("hashchange"));
    expect(root.querySelector('[data-scope="factory"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(root.querySelector('[data-scope="factory"]') ?? null);

    root.querySelector<HTMLElement>('[data-range="7"]')!.click();
    expect(where.hash).toBe("#history?scope=factory&days=7");
    window.dispatchEvent(new Event("hashchange"));
    expect(n.calls).toHaveLength(before); // 30 days held, 14 needed

    root.querySelector<HTMLElement>('[data-range="90"]')!.click();
    expect(where.hash).toBe("#history?scope=factory&days=90");
    window.dispatchEvent(new Event("hashchange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(n.calls).toContain("api/history?days=90");

    root.querySelector<HTMLElement>('[data-scope="all"]')!.click();
    expect(where.hash).toBe("#history?days=90");
    app.stop();
  });

  it("fetches the longer range when it is picked while the first load is still running", async () => {
    vi.useFakeTimers({ now: NOW });
    const root = document.createElement("div");
    document.body.appendChild(root);
    const where = { hash: "#history" };
    const n = net(historyOf(rows));
    const app = startHistory({ root, fetch: n.fetch, location: where, now: () => Date.now() });
    // No tick yet: the 30-day fetch hasn't answered.
    where.hash = "#history?days=90";
    window.dispatchEvent(new Event("hashchange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(n.calls).toContain("api/history?days=90");
    app.stop();
  });

  it("says a feed that answers 404 keeps no history, and still shows the chips", async () => {
    const { root, app } = await boot("404");
    expect(text(root.querySelector('[data-part="none"]'))).toBe("This feed keeps no history.");
    expect(root.querySelectorAll('[data-part="scope"] button')).toHaveLength(3);
    app.stop();
  });

  it("offers Try again after a failure, and loads when it works", async () => {
    vi.useFakeTimers({ now: NOW });
    const root = document.createElement("div");
    document.body.appendChild(root);
    let up = false;
    const good = net(historyOf(rows));
    const fetch: Fetch = (url, init) => (url.startsWith("api/history") && !up ? Promise.reject(new TypeError("down")) : good.fetch(url, init));
    const app = startHistory({ root, fetch, location: { hash: "#history" }, now: () => Date.now() });
    await vi.advanceTimersByTimeAsync(0);
    expect(root.querySelector('[data-part="error"]')).not.toBeNull();
    up = true;
    root.querySelector<HTMLElement>('[data-part="retry"]')!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(root.querySelector('[data-part="error"]')).toBeNull();
    expect(root.querySelectorAll('[data-part="tile"]')).toHaveLength(6);
    app.stop();
  });

  it("works for All when the cockpit's feeds are down", async () => {
    vi.useFakeTimers({ now: NOW });
    const root = document.createElement("div");
    document.body.appendChild(root);
    const good = net(historyOf(rows));
    const fetch: Fetch = (url, init) => (url.startsWith("api/history") ? good.fetch(url, init) : Promise.reject(new TypeError("down")));
    const app = startHistory({ root, fetch, location: { hash: "#history" }, now: () => Date.now() });
    await vi.advanceTimersByTimeAsync(0);
    expect(root.querySelector('[data-part="scope"]')).toBeNull();
    expect(root.querySelectorAll('[data-part="tile"]')).toHaveLength(6);
    app.stop();
  });

  it("stops listening and fetching after stop()", async () => {
    const { root, n, app } = await boot(historyOf(rows));
    app.stop();
    const before = n.calls.length;
    window.dispatchEvent(new Event("hashchange"));
    root.querySelector<HTMLElement>('[data-range="90"]')?.click();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(n.calls).toHaveLength(before);
  });
});

describe("the router", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
    window.location.hash = "";
  });

  it("opens the cockpit at /, and the history page from its link and back", async () => {
    vi.useFakeTimers({ now: NOW });
    const root = document.createElement("div");
    document.body.appendChild(root);
    const n = net(historyOf([]));
    // The shell reads the global fetch when it's given none: serve the same feeds.
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => n.fetch(url, init));
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {} }));
    window.location.hash = "";
    const router = startRouter(root);
    await vi.advanceTimersByTimeAsync(0);
    const link = root.querySelector<HTMLAnchorElement>('[data-part="history-link"]')!;
    expect(link.getAttribute("href")).toBe("#history");
    expect(root.querySelector('[data-page="history"]')).toBeNull();

    window.location.hash = "#history";
    window.dispatchEvent(new Event("hashchange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(root.querySelector('[data-page="history"]')).not.toBeNull();
    expect(root.querySelector('[data-part="history-link"]')).toBeNull();

    // A scope or range change stays on the page.
    window.location.hash = "#history?days=7";
    window.dispatchEvent(new Event("hashchange"));
    expect(root.querySelector('[data-page="history"]')).not.toBeNull();

    window.location.hash = "";
    window.dispatchEvent(new Event("hashchange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(root.querySelector('[data-page="history"]')).toBeNull();
    expect(root.querySelector('[data-part="history-link"]')).not.toBeNull();
    router.stop();
    vi.unstubAllGlobals();
  });
});
