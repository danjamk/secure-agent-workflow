/**
 * The history page's view model (plan C-6, `docs/plans/console-phase-2.md`): pure
 * functions from `GET api/history` rows to the six tiles. Nothing here touches the
 * DOM, the network or the clock.
 *
 * Every Phase 2 field is optional on the wire. A tile whose field the feed doesn't
 * send says it isn't available yet; the rest still render.
 */
import type { History, HistoryRow } from "./api.js";
import { type ScopeChip, inScope } from "./scope.js";
import { duration } from "./view.js";

/** The ranges the page offers, in days. */
export const RANGES = [7, 30, 90] as const;
export type Range = (typeof RANGES)[number];
export const DEFAULT_RANGE: Range = 30;
/** Every tile's shape is the last 14 days, whatever the range. */
export const SHAPE_DAYS = 14;

/** The days the tiles cover: the range, and never fewer than the shape needs. */
export const daysShown = (range: Range): number => Math.max(range, SHAPE_DAYS);

/**
 * How many days to ask the feed for: the days shown, plus one. The feed counts back from
 * the host's today, and the range can end at yesterday (`endDay`), so without the extra
 * day the oldest day shown would never be fetched.
 */
export const daysToFetch = (range: Range): number => daysShown(range) + 1;

// ---- The route in the page's query --------------------------------------------

/** What the page's query names: a scope chip key, one repo within it, and a range. */
export type HistoryRoute = { scope: string | null; repo: string | null; range: Range };

/** The scope, repo and range a query (`?scope=<key>&repo=<repo>&days=30`) names. An unknown range is the default; no scope is "All". */
export function parseHistorySearch(search: string): HistoryRoute {
  const params = new URLSearchParams(search);
  const days = Number(params.get("days"));
  return { scope: params.get("scope") || null, repo: params.get("repo") || null, range: RANGES.find((r) => r === days) ?? DEFAULT_RANGE };
}

/** The query for a route, with a leading `?`, or "" for the defaults. It is relative to the page, so it works under any feed's path. */
export function historySearch(route: Partial<HistoryRoute>): string {
  const params = new URLSearchParams();
  if (route.scope) params.set("scope", route.scope);
  if (route.repo) params.set("repo", route.repo);
  if (route.range !== undefined && route.range !== DEFAULT_RANGE) params.set("days", String(route.range));
  const query = params.toString();
  return query === "" ? "" : `?${query}`;
}

// ---- Days -----------------------------------------------------------------

const DAY_MS = 86_400_000;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const pad2 = (n: number) => String(n).padStart(2, "0");
const localDayOf = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};

/**
 * The `count` days ending at `end`, oldest first. The feed's days are the host's local
 * dates, and this machine can't tell which zone the host is in, so `end` comes from
 * `endDay`, which allows for a day of difference either way.
 */
export function dayList(end: string, count: number): string[] {
  const last = Date.parse(`${end}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => dayOf(last - (count - 1 - i) * DAY_MS));
}

/**
 * The last day of the range: the later of the newest row's day and this machine's local
 * date minus one day. Rows come from run records, so a day with no runs has no row and the
 * newest row alone would pin the range to the last day with runs. A zone gap is under a
 * day, so the local date minus one is a day the host has surely started, and a host ahead
 * of this machine still has its newest row kept. With no rows it is this machine's local date.
 */
export function endDay(rows: HistoryRow[], now: number): string {
  if (rows.length === 0) return localDayOf(now);
  const newest = rows.reduce((end, r) => (r.day > end ? r.day : end), rows[0]!.day);
  const floor = dayOf(Date.parse(`${localDayOf(now)}T00:00:00Z`) - DAY_MS);
  return newest > floor ? newest : floor;
}

// ---- Scope ----------------------------------------------------------------

/**
 * The rows in the scope. A row is in a project by its `repo`. A feed that doesn't split
 * its days by repo can't be scoped: every row stays and `split` says so, so the page can
 * tell the operator rather than show a chip that does nothing.
 */
export function rowsInScope(rows: HistoryRow[], chip: ScopeChip): { rows: HistoryRow[]; split: boolean } {
  if (chip.repos === null) return { rows, split: true };
  if (!rows.some((r) => r.repo !== undefined)) return { rows, split: false };
  return { rows: rows.filter((r) => r.repo !== undefined && inScope(chip, r.repo)), split: true };
}

// ---- Tiles ----------------------------------------------------------------

export type TileKey = "merged" | "runs" | "startToMerge" | "waiting" | "firstPass" | "spendPerMerge";

export type TilePoint = {
  day: string;
  /** Null: the feed has nothing for the day, so the shape leaves a gap. */
  value: number | null;
  /** What the day says on hover and to a screen reader. */
  text: string;
};

export type Tile = {
  key: TileKey;
  label: string;
  /** Runs per day are bars; the rest are a line. */
  shape: "bars" | "line";
  /** False when the feed sends nothing this tile needs. */
  available: boolean;
  /** The figure over the range: "2.3 a day", "1h 5m", "72%", "$3.20"; "—" when the range has none. */
  headline: string;
  /** One line under it, or null. */
  detail: string | null;
  /** The last 14 days, oldest first. */
  points: TilePoint[];
};

type DayFigures = {
  day: string;
  runs: number;
  merged: number;
  costUsd: number;
  /** Whether any row of the day carries a first-pass count. */
  hasFirstPass: boolean;
  /** Merges that carry a first-pass count, and how many of them were first-pass. */
  firstPassOf: number;
  firstPass: number;
  startToMerge: number | null;
  waitMedian: number | null;
  waitTotal: number | null;
  /** Whether any row of the day carries the field, even as null (sent, no value). */
  startSent: boolean;
  waitSent: boolean;
};

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
const defined = (values: Array<number | null | undefined>): number[] => values.filter((v): v is number => typeof v === "number");

/**
 * One day's figures from its rows (one per source, or per source and repo). With several
 * rows the day's median is the median of their medians: the rows carry no counts to weigh
 * them by, and the common case is one row.
 */
function figures(day: string, rows: HistoryRow[]): DayFigures {
  const withFirstPass = rows.filter((r) => r.firstPassMerged !== undefined);
  return {
    day,
    runs: sum(rows.map((r) => r.runs)),
    merged: sum(rows.map((r) => r.merged)),
    costUsd: sum(rows.map((r) => r.costUsd)),
    hasFirstPass: withFirstPass.length > 0,
    firstPassOf: sum(withFirstPass.map((r) => r.merged)),
    firstPass: sum(withFirstPass.map((r) => Math.min(r.firstPassMerged!, r.merged))),
    startToMerge: median(defined(rows.map((r) => r.startToMergeMedianSec))),
    waitMedian: median(defined(rows.map((r) => r.waitMedianSec))),
    waitTotal: rows.some((r) => r.waitTotalSec !== undefined) ? sum(defined(rows.map((r) => r.waitTotalSec))) : null,
    startSent: rows.some((r) => r.startToMergeMedianSec !== undefined),
    waitSent: rows.some((r) => r.waitMedianSec !== undefined || r.waitTotalSec !== undefined),
  };
}

const usd = (value: number) => `$${value.toFixed(2)}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "2.3", "12", "0": one decimal under 10, none above. */
function perDay(n: number): string {
  return n >= 10 ? String(Math.round(n)) : String(Math.round(n * 10) / 10);
}

const seconds = (sec: number) => duration(sec / 60);
const percent = (fraction: number) => `${Math.round(fraction * 100)}%`;

const NA = "Not available yet";

/** The figures of the range's days, in the order `days` lists them. */
function figuresFor(rows: HistoryRow[], days: string[]): DayFigures[] {
  const byDay = new Map<string, HistoryRow[]>();
  for (const row of rows) byDay.set(row.day, [...(byDay.get(row.day) ?? []), row]);
  return days.map((day) => figures(day, byDay.get(day) ?? []));
}

/**
 * The six tiles. `rows` are already in scope. The headline covers the last `range` days
 * and the shape the last 14, both ending at `end`.
 */
export function tiles(rows: HistoryRow[], range: Range, end: string): Tile[] {
  const all = figuresFor(rows, dayList(end, daysShown(range)));
  const inRange = all.slice(all.length - range);
  const shape = all.slice(all.length - SHAPE_DAYS);
  const points = (value: (d: DayFigures) => number | null, text: (v: number) => string, none: string): TilePoint[] =>
    shape.map((d) => {
      const v = value(d);
      return { day: d.day, value: v, text: `${d.day}: ${v === null ? none : text(v)}` };
    });

  const merged = sum(inRange.map((d) => d.merged));
  const runs = sum(inRange.map((d) => d.runs));
  const cost = sum(inRange.map((d) => d.costUsd));
  const startMedians = defined(inRange.map((d) => d.startToMerge));
  const waitMedians = defined(inRange.map((d) => d.waitMedian));
  const waitTotals = defined(inRange.map((d) => d.waitTotal));
  const firstPassOf = sum(inRange.map((d) => d.firstPassOf));
  const firstPass = sum(inRange.map((d) => d.firstPass));
  const startHas = inRange.some((d) => d.startSent);
  const waitHas = inRange.some((d) => d.waitSent);
  const firstPassHas = inRange.some((d) => d.hasFirstPass);

  const startMedian = median(startMedians);
  const waitMedian = median(waitMedians);
  const waitTotal = waitTotals.length === 0 ? null : sum(waitTotals);

  return [
    {
      key: "merged",
      label: "Merged per day",
      shape: "line",
      available: true,
      headline: `${perDay(merged / range)} a day`,
      detail: `${merged} merged in ${range} days`,
      points: points((d) => d.merged, (v) => plural(v, "merge", "merges"), "no data"),
    },
    {
      key: "runs",
      label: "Runs per day",
      shape: "bars",
      available: true,
      headline: `${perDay(runs / range)} a day`,
      detail: `${runs} ${runs === 1 ? "run" : "runs"} in ${range} days`,
      points: points((d) => d.runs, (v) => plural(v, "run", "runs"), "no data"),
    },
    {
      key: "startToMerge",
      label: "Start to merge",
      shape: "line",
      available: startHas,
      headline: startHas ? (startMedian === null ? "—" : seconds(startMedian)) : NA,
      detail: startHas ? "Median of each day's median" : "This feed doesn't send start-to-merge time yet.",
      points: points((d) => d.startToMerge, seconds, "no merges"),
    },
    {
      key: "waiting",
      label: "Waiting on the operator",
      shape: "line",
      available: waitHas,
      headline: waitHas ? (waitMedian === null ? "—" : seconds(waitMedian)) : NA,
      detail: waitHas
        ? `Median of each day's median${waitTotal === null ? "" : ` · ${seconds(waitTotal)} in all`}`
        : "This feed doesn't send waiting time yet.",
      points: points((d) => d.waitMedian, seconds, "nothing waited"),
    },
    {
      key: "firstPass",
      label: "First-pass merges",
      shape: "line",
      available: firstPassHas,
      headline: firstPassHas ? (firstPassOf === 0 ? "—" : percent(firstPass / firstPassOf)) : NA,
      detail: firstPassHas ? `${firstPass} of ${plural(firstPassOf, "merge", "merges")} needed no send-back` : "This feed doesn't send first-pass merges yet.",
      points: points((d) => (d.firstPassOf === 0 ? null : d.firstPass / d.firstPassOf), percent, "no merges"),
    },
    {
      key: "spendPerMerge",
      label: "Spend per merge",
      shape: "line",
      available: true,
      headline: merged === 0 ? "—" : usd(cost / merged),
      detail: merged === 0 ? "No merges in this range" : `${usd(cost)} over ${plural(merged, "merge", "merges")}`,
      points: points((d) => (d.merged === 0 ? null : d.costUsd / d.merged), usd, "no merges"),
    },
  ];
}

// ---- The page's view ------------------------------------------------------

export type HistoryView = {
  tiles: Tile[];
  /** A line to show above the tiles, or null. */
  note: string | null;
  /** The feed answered but has no rows in the scope and range. */
  empty: boolean;
};

/** What the page shows for a feed's history, a scope and a range. */
export function historyView(history: History, chip: ScopeChip, range: Range, now: number): HistoryView {
  const scoped = rowsInScope(history.rows, chip);
  const end = endDay(history.rows, now);
  const first = dayList(end, range)[0]!;
  const empty = !scoped.rows.some((r) => r.day >= first && r.day <= end);
  const notes: string[] = [];
  if (!scoped.split) notes.push("This feed's history isn't split by repo yet, so every project shows the same figures.");
  if (history.note !== undefined) notes.push(history.note);
  return { tiles: tiles(scoped.rows, range, end), note: notes.length === 0 ? null : notes.join(" "), empty };
}
