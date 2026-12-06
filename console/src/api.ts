/**
 * The console's typed data client (W1-1). Types and fetch functions for the route
 * contract in docs/plans/console-phase-1.md: the three read routes and Stop.
 *
 * Two feeds serve these routes (ADR-012): the orchestrator, and a local host's
 * snapshot feed of static files. So:
 *
 * - Every URL is relative to the page (`api/waiting`, never `/api/waiting`), so
 *   one build works at `/` and under a source's path such as `/<source>/`.
 * - The body is parsed as JSON whatever its Content-Type says: the snapshot feed
 *   is served as text/plain. The shape is what's checked, never the header.
 * - A response that doesn't match the contract throws an ApiError. The client
 *   never returns partial data.
 */

// ---- The route contract ----------------------------------------------------

export type Operator = { email: string; login: string };
/** On every response (ADR-013): which source and host it describes. */
export type Origin = { source: string | null; host: string | null };

export type WaitingKind = "blocked" | "approval" | "failed";

/**
 * What the operator does about a waiting item (Phase 2, plan C-1). On the wire it's
 * the item's `action` when that is a string; see `WaitingItem.actionKind`.
 */
export type ActionKind = "merge" | "answer" | "hands_on" | "unstick" | "deploy" | "plan";

/** Lines to run by hand, as `account` on `host`. The console copies them and never runs them. */
export type WaitingCommand = { account: string; host: string; lines: string[] };

export type WaitingItem = {
  source?: string; // combined feed only (ADR-013)
  kind: WaitingKind;
  repo: string;
  since: string;
  issue: { number: number; title: string; url: string; area: string | null };
  question: string | null; // blocked: the handoff note's Question line, as plain text
  replyUrl: string | null; // blocked: the handoff note comment
  pr: {
    number: number;
    title: string;
    url: string;
    tierLine: string | null;
    tierFiles: string[];
    checksPassed: number;
    checksTotal: number;
  } | null;
  failedCheck: { name: string; url: string } | null; // failed
  profile: string | null; // failed
  runs: number | null; // failed
  costUsd: number | null; // failed
  /**
   * What the operator does next (diligence-kit 216): the primary button's verb and
   * the line above it. Absent on an older feed, or when `action` is a string.
   */
  action?: { verb: string; text: string; then?: string };
  /**
   * The Phase 2 action type. The plan's `action` is a string (`"merge"`), while
   * diligence-kit 216's is an object, and both arrive under the same key. A string
   * lands here; an object stays in `action`. A string this console doesn't know
   * reads as absent. Use `actionOf` (view model) to get a value whatever the feed sent.
   */
  actionKind?: ActionKind;
  /** hands_on and deploy: what to run, and where. Absent on an older feed, or when null. */
  command?: WaitingCommand;
  /** Position in the operator's order, lowest first. Absent on an older feed. */
  priority?: number;
};

/** GET api/waiting */
export type Waiting = Origin & { generatedAt: string; operator: Operator; items: WaitingItem[] };

export type RunState = "queued" | "waiting" | "running" | "blocked" | "in review" | "merged" | "failed" | "stopped";
export type StopStepName = "requested" | "token_revoked" | "sandbox_torn_down";

export type Run = {
  source?: string; // combined feed only (ADR-013)
  id: string;
  repo: string;
  issue: {
    number: number;
    title: string;
    url: string;
    area: string | null;
    milestone: string | null;
    expectedTier: 1 | 2 | 3 | null;
    holdsLock: boolean | null;
    blocks: number[];
  };
  state: RunState;
  startedAt: string;
  endedAt: string | null;
  profile: string;
  model: string;
  escalated: boolean;
  costUsd: number | null;
  budgetUsedPct: number | null;
  prUrl: string | null;
  logUrl: string | null;
  stoppedBy: string | null;
  stoppedAt: string | null;
  stopSteps: Array<{ step: StopStepName; at: string }>;
  /** Phase 2: where the run is, such as "implementing" or "checks". Absent on an older feed. */
  stage?: string;
};

/** GET api/runs?since=<time> */
export type Runs = Origin & { generatedAt: string; operator: Operator; runs: Run[] };

export type Pause = {
  reason: "spend" | "operator" | "usage_limit";
  since: string;
  until: string | null; // null: until someone resumes it
  note: string | null; // operator: the reason they gave
  by: string | null; // operator: who paused (ADR-013)
} | null;

/**
 * One source's share of today's use, from `spend.shareToday` (diligence-kit #214).
 * `share` is a fraction of the day's use; the console divides by the sum, so
 * percentages work too.
 */
export type SourceShare = { source: string; share: number };

/**
 * The last usage-limit hit the dispatcher recorded: which window (a plan's
 * 5-hour "session" or "weekly" window), when, and when it resets. Claude Code
 * doesn't expose the windows' percentages to headless runs, so this is all the
 * feed can say about the subscription.
 */
export type LimitHit = { window: string; at: string; resetsAt: string | null };
export type Usage = { lastLimitHit: LimitHit | null };

export type WaitReasonKind = "blocker" | "area_lock" | "slot" | "spend" | "paused" | "other";

/** `check` is optional: a feed older than ADR-013's addition has no such route, which reads as false. */
export type Controls = { pause: boolean; resume: boolean; check?: boolean };

/** The rolling last 24 hours, not the spend day (diligence-kit K-3). */
export type Last24h = { merged: number; runsFinished: number; sentBack: number; failed: number; costUsd: number };

/** One scope chip: a name and the repos it covers, in chip order. Combined feed only. */
export type Project = { key: string; label: string; repos: string[] };

export type DeployState = "current" | "ready" | "deploying" | "rolled_back" | "failed";

/** One installable component and where it stands (danjamk/devbox#95). Versions are commit SHAs. */
export type DeployComponent = {
  key: string;
  label: string;
  source: string | null;
  running: string | null;
  ready: string | null;
  state: DeployState;
  step: string | null;
  at: string | null;
  by: string | null;
  note: string | null;
};

/** `available` false: the feed has a deployer but this operator can't use it. */
export type Deploy = { components: DeployComponent[]; available: boolean };

export type SourceSummary = {
  source: string;
  host: string | null;
  generatedAt: string;
  stale: boolean; // generatedAt more than 3 minutes old
  pause: Pause;
  spend: { todayUsd: number; limitUsd: number; paused: boolean; resetsAt: string };
  slots: { used: number; cap: number };
  queued: number;
  controls: Controls;
  /** Phase 2: this source's own last 24 hours. Absent on an older feed. */
  last24h?: Last24h;
  /** Why a source that should be working isn't (diligence-kit #278). Absent when it is working, or on an older feed. */
  idle?: Idle;
  /** True for a source that is dormant on purpose: it never shows an idle line. Absent on an older feed. */
  dormant?: boolean;
};

/** `reason` is a short code such as `waiting_on_review`; `detail` is the feed's own words, such as `#270`. Either may be empty. */
export type Idle = { reason: string; detail: string };

/** GET api/factory */
export type Factory = Origin & {
  generatedAt: string;
  operator: Operator;
  spend: {
    todayUsd: number;
    limitUsd: number;
    paused: boolean;
    resetsAt: string;
    hourly: Array<{ hour: string; usd: number }> | null;
    /** Each source's share of today's use. Absent before diligence-kit #214. */
    shareToday?: SourceShare[];
  };
  /** Subscription usage limits. Absent before diligence-kit #214. */
  usage?: Usage;
  slots: { used: number; cap: number };
  queued: number;
  queuedBehindSpend: number;
  milestones: Array<{ repo: string; title: string }>;
  mergedToday: number;
  /** Why nothing new starts, or null while dispatching (ADR-012). */
  pause: Pause;
  /** Each issue waiting to start, with every reason (spec 0002, Waiting reasons). */
  queue: Array<{
    source?: string; // combined feed only, when the feed tags it
    repo: string;
    issue: { number: number; title: string; url: string };
    reasons: Array<{ kind: WaitReasonKind; detail: string }>;
  }>;
  /** False on the snapshot feed: the frontend hides Stop. */
  stopAvailable: boolean;
  /** Whether api/pause and api/resume exist on this feed (ADR-013). */
  controls: Controls;
  /** Combined feed only, else null: one summary per source, never summed. */
  sources: SourceSummary[] | null;
  /** Phase 2. The last 24 hours; on a combined feed the sum across sources. Absent on an older feed. */
  last24h?: Last24h;
  /** Phase 2. Scope chips, in order. Combined feed only; absent otherwise. */
  projects?: Project[];
  /** Phase 2. The running dispatcher's build, such as a short commit SHA. Absent on an older feed. */
  version?: string;
  /** Phase 2. Push-button deploys (danjamk/devbox#95). Absent when the feed has no deployer. */
  deploy?: Deploy;
};

/**
 * One row of `GET api/history` (ADR-013): a source's day, and from Phase 2 on a repo's
 * day too. `day` is the host's local date. Interrupted runs count in `runs` and
 * `costUsd`, not in `failed`.
 *
 * Everything after `costPerMergedUsd` is optional (plan C-6, danjamk/devbox#94): a feed
 * that doesn't send it still renders, and the tile it feeds says it isn't available yet.
 */
export type HistoryRow = {
  source: string;
  /** Present when the feed splits a source's day by repo; scope chips filter on it. */
  repo?: string;
  day: string; // YYYY-MM-DD
  runs: number;
  costUsd: number;
  interrupted: number;
  failed: number;
  merged: number;
  costPerMergedUsd: number | null;
  /** Merges that needed no send-back, out of `merged`. */
  firstPassMerged?: number;
  /** The day's median from the first run's start to the merge, in seconds. */
  startToMergeMedianSec?: number | null;
  /** The day's median time an item waited on the operator, from `wait-record/1` lines. */
  waitMedianSec?: number | null;
  /** The day's total time items waited on the operator. */
  waitTotalSec?: number;
};

/** GET api/history?days=<1-366>. Only feeds that keep history serve it; the others answer 404. */
export type History = {
  source: string | null;
  generatedAt: string;
  days: number;
  rows: HistoryRow[];
  note?: string; // e.g. "no history logs yet"
};

/** POST api/runs/<repo>/<issue>/stop answers 202 with this. */
export type StopAccepted = { runId: string; state: "stopping" | "stopped" };

/** POST api/pause and api/resume answer 202 with this (ADR-013). */
export type QueueAccepted = { requestId: string; state: "pausing" | "resuming" };

// ---- Errors ----------------------------------------------------------------

/**
 * Why a call failed:
 * - `network`: the request never got an answer.
 * - `status`: an answer that wasn't the expected status.
 * - `json`: the body isn't JSON.
 * - `shape`: JSON that doesn't match the contract. `path` names the field.
 */
export type ApiErrorKind = "network" | "status" | "json" | "shape";

export class ApiError extends Error {
  override readonly name = "ApiError";
  constructor(
    readonly kind: ApiErrorKind,
    readonly url: string,
    message: string,
    readonly status: number | null = null,
    readonly path: string | null = null,
  ) {
    super(`${url}: ${message}`);
  }
}

// ---- Shape checks ----------------------------------------------------------

/** Checks a value and returns a fresh copy holding only the contract's fields. */
type Check<T> = (value: unknown, path: string) => T;

class ShapeError extends Error {
  constructor(readonly path: string, readonly expected: string) {
    super(`${path || "body"}: expected ${expected}`);
  }
}

const fail = (path: string, expected: string): never => {
  throw new ShapeError(path, expected);
};

const str: Check<string> = (v, p) => (typeof v === "string" ? v : fail(p, "a string"));
const num: Check<number> = (v, p) => (typeof v === "number" && Number.isFinite(v) ? v : fail(p, "a number"));
const int: Check<number> = (v, p) => (Number.isInteger(v) ? (v as number) : fail(p, "an integer"));
const bool: Check<boolean> = (v, p) => (typeof v === "boolean" ? v : fail(p, "true or false"));
/** ISO 8601 UTC, as the contract's times are. */
const time: Check<string> = (v, p) =>
  typeof v === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?Z$/.test(v) && !Number.isNaN(Date.parse(v))
    ? v
    : fail(p, "an ISO 8601 UTC time");

function oneOf<const T extends readonly (string | number)[]>(...values: T): Check<T[number]> {
  return (v, p) => (values.includes(v as T[number]) ? (v as T[number]) : fail(p, `one of ${values.join(", ")}`));
}

function nullable<T>(check: Check<T>): Check<T | null> {
  return (v, p) => (v === null ? null : check(v, p));
}

/** A field that's absent on some feeds, such as `source` on a single-source feed. */
function optional<T>(check: Check<T>): Check<T | undefined> {
  return (v, p) => (v === undefined ? undefined : check(v, p));
}

/**
 * For fields added after the contract was fixed: absent, null or a shape this
 * console doesn't know reads as absent, so a feed that moves ahead of the
 * console can't blank the page. Every other field stays strict.
 */
function tolerant<T>(check: Check<T>): Check<T | undefined> {
  return (v, p) => {
    if (v === undefined || v === null) return undefined;
    try {
      return check(v, p);
    } catch (error) {
      if (error instanceof ShapeError) return undefined;
      throw error;
    }
  };
}

function list<T>(check: Check<T>): Check<T[]> {
  return (v, p) => (Array.isArray(v) ? v.map((item, i) => check(item, `${p}[${i}]`)) : fail(p, "an array"));
}

function record<T extends Record<string, unknown>>(fields: { [K in keyof T]-?: Check<T[K]> }): Check<T> {
  return (v, p) => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) return fail(p, "an object");
    const input = v as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(fields) as Array<keyof T & string>) {
      const field = fields[key](input[key], p ? `${p}.${key}` : key);
      if (field !== undefined) out[key] = field;
    }
    return out as T;
  };
}

const operator = record<Operator>({ email: str, login: str });
const origin = { source: nullable(str), host: nullable(str) };
const issueLink = record<Factory["queue"][number]["issue"]>({ number: int, title: str, url: str });
const slots = record<Factory["slots"]>({ used: int, cap: int });
const controls = record<Controls>({ pause: bool, resume: bool, check: optional(bool) });

const actionKind = oneOf("merge", "answer", "hands_on", "unstick", "deploy", "plan");
const waitingCommand = record<WaitingCommand>({ account: str, host: str, lines: list(str) });

const waitingFields = record<WaitingItem>({
  source: optional(str),
  kind: oneOf("blocked", "approval", "failed"),
  repo: str,
  since: time,
  issue: record<WaitingItem["issue"]>({ number: int, title: str, url: str, area: nullable(str) }),
  question: nullable(str),
  replyUrl: nullable(str),
  pr: nullable(
    record<NonNullable<WaitingItem["pr"]>>({
      number: int,
      title: str,
      url: str,
      tierLine: nullable(str),
      tierFiles: list(str),
      checksPassed: int,
      checksTotal: int,
    }),
  ),
  failedCheck: nullable(record<NonNullable<WaitingItem["failedCheck"]>>({ name: str, url: str })),
  profile: nullable(str),
  runs: nullable(int),
  costUsd: nullable(num),
  action: tolerant(record<NonNullable<WaitingItem["action"]>>({ verb: str, text: str, then: tolerant(str) })),
  priority: tolerant(int),
  actionKind: () => undefined, // read from `action` below
  command: tolerant(waitingCommand),
});

/** `action` is an object on one feed and a string on another: each fills its own field. */
const waitingItem: Check<WaitingItem> = (v, p) => {
  const item = waitingFields(v, p);
  const kind = tolerant(actionKind)((v as Record<string, unknown>).action, p ? `${p}.action` : "action");
  return kind === undefined ? item : { ...item, actionKind: kind };
};

export const checkWaiting = record<Waiting>({
  ...origin,
  generatedAt: time,
  operator,
  items: list(waitingItem),
});

const run = record<Run>({
  source: optional(str),
  id: str,
  repo: str,
  issue: record<Run["issue"]>({
    number: int,
    title: str,
    url: str,
    area: nullable(str),
    milestone: nullable(str),
    expectedTier: nullable(oneOf(1, 2, 3)),
    holdsLock: nullable(bool),
    blocks: list(int),
  }),
  state: oneOf("queued", "waiting", "running", "blocked", "in review", "merged", "failed", "stopped"),
  startedAt: time,
  endedAt: nullable(time),
  profile: str,
  model: str,
  escalated: bool,
  costUsd: nullable(num),
  budgetUsedPct: nullable(num),
  prUrl: nullable(str),
  logUrl: nullable(str),
  stoppedBy: nullable(str),
  stoppedAt: nullable(time),
  stopSteps: list(
    record<Run["stopSteps"][number]>({ step: oneOf("requested", "token_revoked", "sandbox_torn_down"), at: time }),
  ),
  stage: tolerant(str),
});

export const checkRuns = record<Runs>({ ...origin, generatedAt: time, operator, runs: list(run) });

const pause: Check<Pause> = nullable(
  record<NonNullable<Pause>>({
    reason: oneOf("spend", "operator", "usage_limit"),
    since: time,
    until: nullable(time),
    note: nullable(str),
    by: nullable(str),
  }),
);

const sourceShare = record<SourceShare>({ source: str, share: num });
const usage = record<Usage>({
  lastLimitHit: nullable(record<LimitHit>({ window: str, at: time, resetsAt: nullable(time) })),
});

const last24h = tolerant(record<Last24h>({ merged: int, runsFinished: int, sentBack: int, failed: int, costUsd: num }));

const project = record<Project>({ key: str, label: str, repos: list(str) });

const deploy = tolerant(
  record<Deploy>({
    components: list(
      record<DeployComponent>({
        key: str,
        label: str,
        source: nullable(str),
        running: nullable(str),
        ready: nullable(str),
        state: oneOf("current", "ready", "deploying", "rolled_back", "failed"),
        step: nullable(str),
        at: nullable(time),
        by: nullable(str),
        note: nullable(str),
      }),
    ),
    available: bool,
  }),
);

const daySpend = { todayUsd: num, limitUsd: num, paused: bool, resetsAt: time };

export const checkFactory = record<Factory>({
  ...origin,
  generatedAt: time,
  operator,
  spend: record<Factory["spend"]>({
    ...daySpend,
    hourly: nullable(list(record<{ hour: string; usd: number }>({ hour: time, usd: num }))),
    shareToday: tolerant(list(sourceShare)),
  }),
  usage: tolerant(usage),
  slots,
  queued: int,
  queuedBehindSpend: int,
  milestones: list(record<Factory["milestones"][number]>({ repo: str, title: str })),
  mergedToday: int,
  pause,
  queue: list(
    record<Factory["queue"][number]>({
      source: optional(str),
      repo: str,
      issue: issueLink,
      reasons: list(
        record<Factory["queue"][number]["reasons"][number]>({
          kind: oneOf("blocker", "area_lock", "slot", "spend", "paused", "other"),
          detail: str,
        }),
      ),
    }),
  ),
  stopAvailable: bool,
  controls,
  sources: nullable(
    list(
      record<SourceSummary>({
        source: str,
        host: nullable(str),
        generatedAt: time,
        stale: bool,
        pause,
        spend: record<SourceSummary["spend"]>(daySpend),
        slots,
        queued: int,
        controls,
        last24h,
        idle: tolerant(record<Idle>({ reason: (v, p) => (v === undefined || v === null ? "" : str(v, p)), detail: (v, p) => (v === undefined || v === null ? "" : str(v, p)) })),
        dormant: tolerant(bool),
      }),
    ),
  ),
  last24h,
  projects: tolerant(list(project)),
  version: tolerant((v, p) => (typeof v === "string" && v.trim() !== "" ? v.trim() : fail(p, "a non-empty string"))),
  deploy,
});

const dayText: Check<string> = (v, p) =>
  typeof v === "string" && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) ? v : fail(p, "a YYYY-MM-DD date");
const count: Check<number> = (v, p) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : fail(p, "a non-negative integer"));
const seconds: Check<number> = (v, p) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : fail(p, "a number of seconds"));

/** Null is a value here: the feed sent the field and the day has none. */
const secondsOrNull: Check<number | null | undefined> = (v, p) => (v === null ? null : tolerant(seconds)(v, p));

const historyRow = record<HistoryRow>({
  source: str,
  repo: tolerant(str),
  day: dayText,
  runs: int,
  costUsd: num,
  interrupted: int,
  failed: int,
  merged: int,
  costPerMergedUsd: nullable(num),
  firstPassMerged: tolerant(count),
  startToMergeMedianSec: secondsOrNull,
  waitMedianSec: secondsOrNull,
  waitTotalSec: tolerant(seconds),
});

export const checkHistory = record<History>({
  source: nullable(str),
  generatedAt: time,
  days: int,
  rows: list(historyRow),
  note: tolerant(str),
});

export const checkStopAccepted = record<StopAccepted>({ runId: str, state: oneOf("stopping", "stopped") });
export const checkQueueAccepted = record<QueueAccepted>({ requestId: str, state: oneOf("pausing", "resuming") });

// ---- Fetching --------------------------------------------------------------

/** The browser's fetch by default; tests pass their own. */
export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const defaultFetch: Fetch = (input, init) => fetch(input, init);

async function call<T>(fetchFn: Fetch, url: string, check: Check<T>, expected: number, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetchFn(url, init);
  } catch (error) {
    throw new ApiError("network", url, error instanceof Error ? error.message : String(error));
  }
  if (response.status !== expected) {
    throw new ApiError("status", url, `expected ${expected}, got ${response.status}`, response.status);
  }
  let body: unknown;
  try {
    // Not response.json(): it would work too, but this says plainly that the
    // Content-Type header plays no part.
    body = JSON.parse(await response.text());
  } catch {
    throw new ApiError("json", url, "the body isn't JSON", response.status);
  }
  try {
    return check(body, "");
  } catch (error) {
    if (error instanceof ShapeError) throw new ApiError("shape", url, error.message, response.status, error.path);
    throw error;
  }
}

/** Relative to the page: never a leading slash (ADR-012). */
export const routes = {
  waiting: "api/waiting",
  runs: (since?: string) => (since === undefined ? "api/runs" : `api/runs?since=${encodeURIComponent(since)}`),
  factory: "api/factory",
  stop: (repo: string, issue: number) => `api/runs/${encodeURIComponent(repo)}/${issue}/stop`,
  pause: "api/pause",
  resume: "api/resume",
  check: "api/check",
  deploy: "api/deploy",
  history: (days: number) => `api/history?days=${days}`,
} as const;

export function getWaiting(fetchFn: Fetch = defaultFetch): Promise<Waiting> {
  return call(fetchFn, routes.waiting, checkWaiting, 200);
}

/** The snapshot feed ignores `since` and returns the last 24 hours. */
export function getRuns(since?: string, fetchFn: Fetch = defaultFetch): Promise<Runs> {
  return call(fetchFn, routes.runs(since), checkRuns, 200);
}

export function getFactory(fetchFn: Fetch = defaultFetch): Promise<Factory> {
  return call(fetchFn, routes.factory, checkFactory, 200);
}

/**
 * The per-day history, newest first. A feed that keeps none answers 404, which
 * throws an ApiError with `status` 404: the caller says so rather than failing.
 */
export function getHistory(days: number, fetchFn: Fetch = defaultFetch): Promise<History> {
  return call(fetchFn, routes.history(days), checkHistory, 200);
}

/** Only when `factory.stopAvailable` is true: the snapshot feed has no stop route. */
export function stopRun(repo: string, issue: number, fetchFn: Fetch = defaultFetch): Promise<StopAccepted> {
  return call(fetchFn, routes.stop(repo, issue), checkStopAccepted, 202, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
}

/**
 * Pause or resume a source's queue (ADR-013): nothing new starts, or starting
 * resumes; running work is untouched. `source` is required on a combined feed
 * and left out when the feed names none. Only when `factory.controls` says the
 * route exists. One request: the caller never retries it.
 */
export function setQueue(
  action: "pause" | "resume",
  request: { source: string | null; reason: string },
  fetchFn: Fetch = defaultFetch,
): Promise<QueueAccepted> {
  const body = request.source === null ? { reason: request.reason } : { source: request.source, reason: request.reason };
  return call(fetchFn, routes[action], checkQueueAccepted, 202, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

/**
 * Asks a source's dispatcher to look for ready work now. It changes nothing
 * but timing, so it isn't a hold. `source` is required on a combined feed and
 * left out when the feed names none. Only when `controls.check` is true. The
 * body of the 202 is not read: the feed's own `generatedAt` shows the pass.
 */
export async function checkNow(source: string | null, fetchFn: Fetch = defaultFetch): Promise<void> {
  const url = routes.check;
  let response: Response;
  try {
    response = await fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(source === null ? {} : { source }),
    });
  } catch (error) {
    throw new ApiError("network", url, error instanceof Error ? error.message : String(error));
  }
  if (response.status !== 202 && response.status !== 200) {
    throw new ApiError("status", url, `expected 202, got ${response.status}`, response.status);
  }
}

/**
 * Asks the deployer to install a component's ready build (devbox#95): one request
 * per hold, never retried. Only when `factory.deploy.available` is true. The
 * body of the 202 is not read: the feed's `deploy` shows the steps and the end
 * state, and nothing is assumed from the request.
 */
export async function requestDeploy(component: string, fetchFn: Fetch = defaultFetch): Promise<void> {
  const url = routes.deploy;
  let response: Response;
  try {
    response = await fetchFn(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ component }),
    });
  } catch (error) {
    throw new ApiError("network", url, error instanceof Error ? error.message : String(error));
  }
  if (response.status !== 202 && response.status !== 200) {
    throw new ApiError("status", url, `expected 202, got ${response.status}`, response.status);
  }
}
