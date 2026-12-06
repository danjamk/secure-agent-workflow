/**
 * The Phase 1 view model (W1-2): pure functions from the three route responses
 * to what each section of `console/design/screens/phase-1.md` shows. Nothing
 * here touches the DOM, the network or the clock: the caller passes `now`.
 *
 * The spend day is the UTC day, because the coordinator totals and resets spend
 * per UTC day (ADR-005). Every forecast runs to `spend.resetsAt`, never to the
 * viewer's local midnight, and every clock time here is UTC.
 */
import type { Controls, Factory, Pause, Run, Runs, SourceSummary, WaitReasonKind, Waiting, WaitingItem } from "./api.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Spend at or above this share of the limit shows caution. */
export const CAUTION_SHARE = 0.8;
/** Live until this long passes without a successful fetch. */
export const FETCH_TIMEOUT_MS = 30_000;
/** Live until the data's `generatedAt` is older than this. */
export const STALE_AFTER_MS = 3 * MINUTE;
/** The cost check's tolerance, in cents. */
export const COST_TOLERANCE_CENTS = 1;
/** Cost by run today shows this many bars, then "+ N more". */
export const TOP_RUNS = 4;

// ---- Formatting ------------------------------------------------------------

const pad = (n: number) => String(n).padStart(2, "0");

const clockFormat = () =>
  new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short" });

const toMs = (at: string | number) => Math.floor((typeof at === "number" ? at : Date.parse(at)) / MINUTE) * MINUTE;

/** "8:21 AM CST": the time in the browser's time zone, truncated to the minute, as a clock shows it. The data stays UTC. */
export function clock(at: string | number): string {
  return clockFormat().format(toMs(at)).replace(/\u202f/g, " ");
}

/** "2026-12-02 14:21 UTC": the same moment in UTC, for hover and focus. */
export function utcTitle(at: string | number): string {
  return `${new Date(toMs(at)).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/** "5h 17m", "17m", "0m". */
export function duration(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${m % 60}m` : `${m}m`;
}

/** The start of the spend day: the reset is the next UTC midnight, so 24 hours before it. */
export function dayStart(resetsAt: string): number {
  return Date.parse(resetsAt) - DAY;
}

// ---- Waiting on you --------------------------------------------------------

export type WaitingCard =
  | { kind: "blocked" | "approval" | "failed"; since: string; item: WaitingItem; /** 1-based, when the feed ranks its items. */ position?: number }
  /** `spend.paused` with issues queued behind the limit, and no `pause` to explain it. */
  | { kind: "queue-paused"; since: null; queued: number; resetsAt: string }
  /** The factory's `pause`: why nothing new starts. */
  | {
      kind: "paused";
      reason: NonNullable<Pause>["reason"];
      since: string;
      until: string | null;
      note: string | null;
      by: string | null;
      /** Issues waiting to start while paused: behind the limit for `spend`, else the whole queue. */
      queued: number;
    };

export type WaitingView = {
  count: number;
  /** Factory-wide items first, then blocked, approval, failed; oldest first within each. */
  cards: WaitingCard[];
  /** For the empty state's line ("… 9 merged today."). */
  mergedToday: number;
};

const KIND_ORDER = { blocked: 0, approval: 1, failed: 2 } as const;

export function waitingView(waiting: Waiting, factory: Factory): WaitingView {
  // A feed that ranks its items (diligence-kit 216) sets the order and the numbers;
  // without `priority` on every item, keep the kind-then-age order and no numbers.
  const ranked = waiting.items.length > 0 && waiting.items.every((x) => x.priority !== undefined);
  const items = waiting.items
    .map((item, i) => ({ item, i }))
    .sort(
      (a, b) =>
        (ranked ? a.item.priority! - b.item.priority! : 0) ||
        KIND_ORDER[a.item.kind] - KIND_ORDER[b.item.kind] ||
        Date.parse(a.item.since) - Date.parse(b.item.since) ||
        a.i - b.i,
    )
    .map(({ item }, n): WaitingCard => ({
      kind: item.kind,
      since: item.since,
      item,
      ...(ranked ? { position: n + 1 } : {}),
    }));

  const cards: WaitingCard[] = [];
  const { pause, spend } = factory;
  if (pause) {
    cards.push({
      kind: "paused",
      reason: pause.reason,
      since: pause.since,
      until: pause.until,
      note: pause.note,
      by: pause.by,
      queued: pause.reason === "spend" ? factory.queuedBehindSpend : factory.queued,
    });
  } else if (spend.paused && factory.queuedBehindSpend > 0) {
    cards.push({ kind: "queue-paused", since: null, queued: factory.queuedBehindSpend, resetsAt: spend.resetsAt });
  }
  cards.push(...items);
  return { count: cards.length, cards, mergedToday: factory.mergedToday };
}

// ---- Runs ------------------------------------------------------------------

/** Newest first by start time; runs that started together keep the feed's order. */
export function runsView(runs: Runs): Run[] {
  return runs.runs
    .map((run, i) => ({ run, i }))
    .sort((a, b) => Date.parse(b.run.startedAt) - Date.parse(a.run.startedAt) || a.i - b.i)
    .map(({ run }) => run);
}

// ---- Now and Next ----------------------------------------------------------

export type NowView = {
  /** Running runs, longest-running first. */
  running: Run[];
  /**
   * Why nothing starts, for "Nothing running". A combined feed has one entry per
   * paused source, named; a single-source feed has `factory.pause`, unnamed.
   */
  pauses: Array<{ source: string | null; pause: NonNullable<Pause> }>;
};

export function nowView(runs: Runs, factory: Factory): NowView {
  const running = runs.runs
    .map((run, i) => ({ run, i }))
    .filter(({ run }) => run.state === "running")
    .sort((a, b) => Date.parse(a.run.startedAt) - Date.parse(b.run.startedAt) || a.i - b.i)
    .map(({ run }) => run);

  const pauses: NowView["pauses"] = [];
  if (factory.sources !== null) {
    for (const s of factory.sources) if (s.pause) pauses.push({ source: s.source, pause: s.pause });
  } else if (factory.pause) {
    pauses.push({ source: null, pause: factory.pause });
  }
  return { running, pauses };
}

/** A pause in words: "paused for spend", "paused by the operator: Rotating the agent token". */
export function pauseText(pause: NonNullable<Pause>): string {
  if (pause.reason === "spend") return "paused for spend";
  if (pause.reason === "usage_limit") return "paused at the usage limit";
  const who = pause.by ? `@${pause.by}` : "the operator";
  return `paused by ${who}${pause.note ? `: ${pause.note}` : ""}`;
}

/**
 * A wait reason in plain words, from the feed's `kind` and `detail`:
 * "waiting for #158", "area:provision held by #158", "daily spend cap".
 */
export function reasonText(reason: { kind: WaitReasonKind; detail: string }): string {
  const issue = reason.detail.match(/#\d+/)?.[0];
  const area = reason.detail.match(/area:[\w.-]+/)?.[0];
  switch (reason.kind) {
    case "blocker":
      return issue ? `waiting for ${issue}` : reason.detail;
    case "area_lock":
      return area && issue ? `${area} held by ${issue}` : reason.detail;
    case "slot":
      return "no free run slot";
    case "spend":
      return "daily spend cap";
    case "paused":
      return "queue paused";
    case "other":
      return reason.detail;
  }
}

/**
 * One hold in the words the queue panel uses: "blocked by #270",
 * "area lock: dispatch", "waiting for a slot". `other` is the feed's own words,
 * such as "next milestone".
 */
export function holdText(reason: { kind: WaitReasonKind; detail: string }): string {
  const issue = reason.detail.match(/#\d+/)?.[0];
  const area = reason.detail.match(/area:([\w.-]+)/)?.[1];
  switch (reason.kind) {
    case "blocker":
      return issue ? `blocked by ${issue}` : reason.detail || "blocked";
    case "area_lock":
      return area ? `area lock: ${area}` : reason.detail || "area lock";
    case "slot":
      return "waiting for a slot";
    case "spend":
      return "daily spend cap";
    case "paused":
      return "queue paused";
    case "other":
      return reason.detail || "held";
  }
}

/**
 * A source's idle line, "Idle: waiting on review (#270)", or null when the feed
 * sent none or the source is dormant on purpose.
 */
export function idleLine(panel: { idle?: { reason: string; detail: string }; dormant?: boolean }): string | null {
  if (panel.dormant === true || panel.idle === undefined) return null;
  const words = panel.idle.reason.replace(/[_-]+/g, " ").trim();
  const detail = panel.idle.detail.trim();
  if (words === "" && detail === "") return "Idle";
  return `Idle: ${words}${words !== "" && detail !== "" ? ` (${detail})` : detail}`;
}

export type NextEntry = {
  item: Factory["queue"][number];
  /** The source it belongs to on a combined feed, else null. */
  source: string | null;
  /** The first reason, in words, or null when the feed gave none. */
  reason: string | null;
  /** How many more reasons the feed gave. */
  more: number;
};

/**
 * `factory.queue` in the feed's order. A queue entry names its source when the
 * feed tags it; otherwise, on a combined feed, the source of any run or waiting
 * item in the same repo.
 */
export function nextView(runs: Runs, waiting: Waiting, factory: Factory): NextEntry[] {
  const bySource = new Map<string, string>();
  for (const x of [...runs.runs, ...waiting.items]) if (x.source !== undefined && !bySource.has(x.repo)) bySource.set(x.repo, x.source);
  return factory.queue.map((item) => {
    const first = item.reasons[0];
    return {
      item,
      source: item.source ?? bySource.get(item.repo) ?? null,
      reason: first ? reasonText(first) : null,
      more: Math.max(0, item.reasons.length - 1),
    };
  });
}

export type NextGroup = {
  /** The source's name, or null for the one flat list of a single-source feed. */
  source: string | null;
  /** How many the source has queued, shown or not. */
  total: number;
  /** The first `perSource` entries, in the feed's order. */
  shown: NextEntry[];
  /** How many more the source has past `shown`. */
  hidden: number;
};

/** The header of the group of entries that name no source on a combined feed. */
export const NO_SOURCE = "No source";

/**
 * Next grouped by source in the order each source first appears, at most
 * `perSource` entries each. A feed whose entries name no source is one flat
 * group of `flatCap` entries; on a combined feed an entry with no source goes
 * in its own group, `NO_SOURCE`, even beside a source named "other".
 */
export function nextGroups(entries: NextEntry[], perSource: number, flatCap: number): NextGroup[] {
  if (entries.every((e) => e.source === null)) {
    return entries.length === 0 ? [] : [{ source: null, total: entries.length, shown: entries.slice(0, flatCap), hidden: Math.max(0, entries.length - flatCap) }];
  }
  // Keyed by the source, or null for entries with none, so a source really named "other" stays its own group.
  const bySource = new Map<string | null, NextEntry[]>();
  for (const e of entries) {
    bySource.set(e.source, [...(bySource.get(e.source) ?? []), e]);
  }
  const unsourced = bySource.get(null);
  bySource.delete(null);
  const groups = [...bySource].map(([source, list]) => ({ source: source as string, list }));
  if (unsourced) groups.push({ source: NO_SOURCE, list: unsourced });
  return groups.map(({ source, list }) => ({
    source,
    total: list.length,
    shown: list.slice(0, perSource),
    hidden: Math.max(0, list.length - perSource),
  }));
}

// ---- Spend today -----------------------------------------------------------

export type SpendZone = "safe" | "caution" | "limit";

export type Runway =
  /** The queue is paused for spend until the reset. */
  | { kind: "paused"; resetsAt: string }
  /** The forecast passes the limit: the queue pauses at `at`, `minutesLeft` from now. */
  | { kind: "pauses"; at: number; minutesLeft: number }
  /** At the current rate spend stays within the limit until the reset. */
  | { kind: "within" }
  /** No full hour of spend today yet, so no burn rate. */
  | { kind: "unknown" };

export type SpendView = {
  todayUsd: number;
  limitUsd: number;
  cautionUsd: number;
  zone: SpendZone;
  resetsAt: string;
  /** When the data was generated, in ms: where today's line ends and the projection starts. */
  asOf: number;
  /** When the queue paused for spend (`pause.since`), or null when it isn't paused for spend. */
  pausedAt: string | null;
  /** Spend in the last full UTC hour before `generatedAt`, or null without one today. */
  burnUsdPerHour: number | null;
  /** Spend at `resetsAt` at the current burn rate, or null without a burn rate. */
  forecastUsd: number | null;
  runway: Runway;
  /** "pauses 19:37 · 5h 17m", "within limit today", "paused · resets 00:00". */
  runwayLine: string;
  /** Today's hourly series, for the Runway face. */
  hourly: Array<{ hour: string; usd: number }>;
};

/**
 * The burn rate is the spend in the last full hour before the data was
 * generated: at 14:20, the 13:00 hour. A feed lists hours with spend, so a
 * missing hour inside today is $0. Before 01:00 there's no full hour today.
 */
function burnRate(factory: Factory): number | null {
  const { hourly, resetsAt } = factory.spend;
  if (hourly === null) return null;
  const hour = Math.floor(Date.parse(factory.generatedAt) / HOUR) * HOUR - HOUR;
  if (hour < dayStart(resetsAt)) return null;
  return hourly.find((h) => Date.parse(h.hour) === hour)?.usd ?? 0;
}

export function spendView(factory: Factory, now: number): SpendView {
  const { todayUsd, limitUsd, paused, resetsAt } = factory.spend;
  const cautionUsd = limitUsd * CAUTION_SHARE;
  const zone: SpendZone = paused || todayUsd >= limitUsd ? "limit" : todayUsd >= cautionUsd ? "caution" : "safe";

  const asOf = Date.parse(factory.generatedAt);
  const reset = Date.parse(resetsAt);
  const burnUsdPerHour = burnRate(factory);
  const forecastUsd =
    burnUsdPerHour === null ? null : todayUsd + (burnUsdPerHour * Math.max(0, reset - asOf)) / HOUR;

  let runway: Runway;
  if (paused) runway = { kind: "paused", resetsAt };
  else if (burnUsdPerHour === null || forecastUsd === null) runway = { kind: "unknown" };
  else if (todayUsd >= limitUsd) runway = { kind: "pauses", at: asOf, minutesLeft: 0 };
  else if (forecastUsd > limitUsd) {
    const at = asOf + ((limitUsd - todayUsd) / burnUsdPerHour) * HOUR;
    runway = { kind: "pauses", at, minutesLeft: Math.max(0, Math.round((at - now) / MINUTE)) };
  } else runway = { kind: "within" };

  const runwayLine =
    runway.kind === "paused"
      ? `paused · resets ${clock(resetsAt)}`
      : runway.kind === "pauses"
        ? `pauses ${clock(runway.at)} · ${duration(runway.minutesLeft)}`
        : runway.kind === "within"
          ? "within limit today"
          : "no burn rate yet";

  const start = dayStart(resetsAt);
  const hourly = (factory.spend.hourly ?? []).filter((h) => {
    const t = Date.parse(h.hour);
    return t >= start && t < reset;
  });

  const pausedAt = factory.pause?.reason === "spend" ? factory.pause.since : null;

  return {
    todayUsd,
    limitUsd,
    cautionUsd,
    zone,
    resetsAt,
    asOf,
    pausedAt,
    burnUsdPerHour,
    forecastUsd,
    runway,
    runwayLine,
    hourly,
  };
}

// ---- Cost by run today -----------------------------------------------------

export type CostView = {
  /** Today's runs with a cost, most expensive first. */
  runs: Array<{ run: Run; costUsd: number }>;
  top: Array<{ run: Run; costUsd: number }>;
  /** "+ N more · $X total": the runs past the top four, and their total. */
  more: { count: number; usd: number };
  runsTotalUsd: number;
  todayUsd: number;
  /** True when the runs' costs and `todayUsd` differ by more than a cent. Show both. */
  mismatch: boolean;
};

/** A run counts toward today when it started in the current UTC day. */
export function costView(runs: Runs, factory: Factory): CostView {
  const start = dayStart(factory.spend.resetsAt);
  const end = Date.parse(factory.spend.resetsAt);
  const today = runs.runs
    .filter((run) => {
      const t = Date.parse(run.startedAt);
      return t >= start && t < end && run.costUsd !== null;
    })
    .map((run, i) => ({ run, costUsd: run.costUsd ?? 0, i }))
    .sort((a, b) => b.costUsd - a.costUsd || a.i - b.i)
    .map(({ run, costUsd }) => ({ run, costUsd }));

  // Sum the exact costs and round once: rounding each run first adds up past
  // the tolerance when Claude Code reports fractions of a cent.
  const sum = (rs: Array<{ costUsd: number }>) => rs.reduce((total, r) => total + r.costUsd, 0);
  const toCents = (usd: number) => Math.round(usd * 100) / 100;
  const totalUsd = sum(today);
  const rest = today.slice(TOP_RUNS);
  // The epsilon keeps float noise (0.1 + 0.2) from tipping an exact one-cent gap over.
  const gapCents = Math.abs(totalUsd - factory.spend.todayUsd) * 100;
  return {
    runs: today,
    top: today.slice(0, TOP_RUNS),
    more: { count: rest.length, usd: toCents(sum(rest)) },
    runsTotalUsd: toCents(totalUsd),
    todayUsd: factory.spend.todayUsd,
    mismatch: gapCents > COST_TOLERANCE_CENTS + 1e-6,
  };
}

// ---- Feed state ------------------------------------------------------------

export type FeedInput = {
  now: number;
  /** When the console started polling. */
  startedAt: number;
  /** When the last fetch of all three routes succeeded, or null before the first. */
  lastSuccessAt: number | null;
  /** The `generatedAt` of each route's latest response. The oldest decides. */
  generatedAt: string[];
};

export type FeedState =
  | { state: "connecting" }
  | { state: "live"; lastFreshAt: number }
  | {
      state: "lost";
      /** `fetch`: no successful fetch for 30 s. `stale`: the data itself is over 3 minutes old. */
      why: "fetch" | "stale";
      /** When the data shown was fresh, or null if nothing ever arrived. */
      lastFreshAt: number | null;
      /** Time since then, for the chip ("FEED LOST 00:14"). */
      sinceMs: number | null;
    };

/**
 * Live until 30 seconds pass without a successful fetch, or until the data's
 * `generatedAt` is more than 3 minutes old. A stopped dispatcher on the
 * snapshot feed leaves its last files in place, so fetches keep succeeding and
 * a stale `generatedAt` is the only sign (ADR-012).
 */
export function feedState({ now, startedAt, lastSuccessAt, generatedAt }: FeedInput): FeedState {
  if (lastSuccessAt === null || generatedAt.length === 0) {
    return now - startedAt >= FETCH_TIMEOUT_MS
      ? { state: "lost", why: "fetch", lastFreshAt: null, sinceMs: null }
      : { state: "connecting" };
  }
  const generated = Math.min(...generatedAt.map((t) => Date.parse(t)));
  // The data can't be fresher than when it was generated or when it arrived.
  const lastFreshAt = Math.min(generated, lastSuccessAt);
  const lost = (why: "fetch" | "stale"): FeedState => ({
    state: "lost",
    why,
    lastFreshAt,
    sinceMs: Math.max(0, now - lastFreshAt),
  });
  if (now - generated > STALE_AFTER_MS) return lost("stale");
  if (now - lastSuccessAt >= FETCH_TIMEOUT_MS) return lost("fetch");
  return { state: "live", lastFreshAt };
}

// ---- Subscription use ------------------------------------------------------

/** The one line behind every "API-equivalent" label, shown on hover and focus. */
export const API_EQUIVALENT_NOTE =
  "Estimated at API prices. A subscription isn't billed per token; this shows relative use.";

/**
 * A usage window in words. The feed names it as the dispatcher recorded it
 * ("session", "weekly", or something newer): the 5-hour and weekly windows are
 * the plan's own, and anything else shows as written.
 */
export function usageWindowLabel(window: string): string {
  const w = window.toLowerCase();
  if (/session|5.?h|five/.test(w)) return "5-hour session";
  if (/week|7.?d|seven/.test(w)) return "weekly";
  return w.replace(/[_-]+/g, " ").trim() || "usage";
}

/** "7:37 PM CST", with the weekday when it isn't on the `ref` day, locally: "Mon 2:00 PM CST". */
export function when(at: string | number, ref: string | number): string {
  const ms = typeof at === "number" ? at : Date.parse(at);
  const refMs = typeof ref === "number" ? ref : Date.parse(ref);
  const day = (t: number) => new Date(t).toDateString();
  const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(ms);
  return `${day(ms) === day(refMs) ? "" : `${weekday} `}${clock(ms)}`;
}

export type SubscriptionView = {
  /** The last limit hit today, or null: "No usage limits hit today". */
  lastHit: { window: string; at: string; resetsAt: string | null; hitText: string; resetsText: string | null } | null;
  /** Each source paused for a usage limit, with the time left. A single-source feed has one, unnamed. */
  paused: Array<{ source: string | null; until: string | null; countdown: string }>;
};

/**
 * What the Subscription block shows. A hit from before today's reset window
 * isn't today's, so it reads as none; a pause that's still on shows whenever it began.
 */
export function subscriptionView(factory: Factory, now: number): SubscriptionView {
  const hit = factory.usage?.lastLimitHit ?? null;
  const today = hit !== null && Date.parse(hit.at) >= dayStart(factory.spend.resetsAt);
  const lastHit =
    hit !== null && today
      ? {
          window: usageWindowLabel(hit.window),
          at: hit.at,
          resetsAt: hit.resetsAt,
          hitText: when(hit.at, hit.at),
          resetsText: hit.resetsAt === null ? null : when(hit.resetsAt, hit.at),
        }
      : null;

  const paused: SubscriptionView["paused"] = [];
  const add = (source: string | null, pause: Pause) => {
    if (pause?.reason !== "usage_limit") return;
    const left = pause.until === null ? null : Date.parse(pause.until) - now;
    paused.push({
      source,
      until: pause.until,
      countdown: left === null ? "until it's resumed" : left <= 0 ? "resuming now" : `resumes in ${duration(Math.ceil(left / MINUTE))}`,
    });
  };
  if (factory.sources !== null) for (const s of factory.sources) add(s.source, s.pause);
  else add(null, factory.pause);
  return { lastHit, paused };
}

export type ShareSegment = { source: string; share: number; percent: number };

/**
 * Each source's share of today's use, largest first, scaled to add up to 1 so
 * fractions and percentages both draw right. Empty without shares, or when
 * they're all zero.
 */
export function shareView(factory: Factory): ShareSegment[] {
  const shares = (factory.spend.shareToday ?? []).filter((s) => s.share > 0);
  const total = shares.reduce((sum, s) => sum + s.share, 0);
  if (total <= 0) return [];
  return shares
    .map((s, i) => ({ s, i }))
    .sort((a, b) => b.s.share - a.s.share || a.i - b.i)
    .map(({ s }) => ({ source: s.source, share: s.share / total, percent: Math.round((s.share / total) * 100) }));
}

// ---- Sources, Pause and Resume (ADR-013) -----------------------------------

/**
 * One queue the console can show and pause: a source on a combined feed, or
 * the single-source feed's own queue (`source` null) when it offers controls.
 */
export type QueuePanel = Omit<SourceSummary, "source" | "stale" | "controls"> & {
  source: string | null;
  stale: boolean;
  controls: Controls;
};

/**
 * A panel per entry in `factory.sources`, in the feed's order, each with its
 * own spend, slots, pause and `stale`. A single-source feed has one, only when
 * it offers Pause or Resume: without controls there is nothing to show beyond
 * what the page already does.
 */
export function queuePanels(factory: Factory): QueuePanel[] {
  if (factory.sources !== null) return factory.sources;
  if (!factory.controls.pause && !factory.controls.resume && factory.controls.check !== true) return [];
  const { source, host, generatedAt, pause, spend, slots, queued, controls } = factory;
  return [{ source, host, generatedAt, stale: false, pause, spend: { todayUsd: spend.todayUsd, limitUsd: spend.limitUsd, paused: spend.paused, resetsAt: spend.resetsAt }, slots, queued, controls }];
}

/** The panel's figures as a factory, so the spend view and gauge draw them. No hourly series, so no burn rate. */
export function panelFactory(factory: Factory, panel: QueuePanel): Factory {
  return {
    ...factory,
    generatedAt: panel.generatedAt,
    pause: panel.pause,
    spend: { todayUsd: panel.spend.todayUsd, limitUsd: panel.spend.limitUsd, paused: panel.spend.paused, resetsAt: panel.spend.resetsAt, hourly: null },
    slots: panel.slots,
    queued: panel.queued,
  };
}

/**
 * One source's feed state. The page's own state wins when it is lost: nothing
 * arrives at all. Otherwise only this source's `stale` flag makes it lost, so a
 * stale source never marks another one stale.
 */
export function sourceFeed(feed: FeedState, panel: Pick<QueuePanel, "stale" | "generatedAt">, now: number): FeedState {
  if (feed.state === "lost" || !panel.stale) return feed;
  const at = Date.parse(panel.generatedAt);
  return { state: "lost", why: "stale", lastFreshAt: at, sinceMs: Math.max(0, now - at) };
}

/** The sources a combined feed marks stale, by name. */
export function staleSources(factory: Factory): string[] {
  return (factory.sources ?? []).filter((s) => s.stale).map((s) => s.source);
}

/** What a figure that spans sources leaves out: "Leaves out source-c (feed lost)", or null. */
export function crossSourceNote(factory: Factory): string | null {
  const stale = staleSources(factory);
  return stale.length === 0 ? null : `Leaves out ${stale.join(", ")} (feed lost)`;
}

/** The pause as `source` has it: that source's on a combined feed, the factory's otherwise. */
export function pauseOf(factory: Factory, source: string | null): Pause {
  if (factory.sources === null) return factory.pause;
  return factory.sources.find((s) => s.source === source)?.pause ?? null;
}

export type QueueAction = {
  /** Which hold the panel offers, or null: a pause set for spend or a usage limit isn't the operator's to clear. */
  kind: "pause" | "resume" | null;
  /** Why the offered hold can't be pressed now, or null. */
  blocked: string | null;
};

/**
 * Pause while the queue runs, Resume while the operator's own pause holds it,
 * and only when the feed says the route exists. Resume clears a pause the
 * console may be showing out of date, so it waits while this source's data
 * (or the page's) is stale; Pause is idempotent, so it never does.
 */
export function queueAction(panel: QueuePanel, lost: boolean): QueueAction {
  if (panel.pause === null) return { kind: panel.controls.pause ? "pause" : null, blocked: null };
  if (panel.pause.reason !== "operator" || !panel.controls.resume) return { kind: null, blocked: null };
  return { kind: "resume", blocked: lost || panel.stale ? "Resume waits for a fresh feed" : null };
}
