/// <reference lib="dom" />
/**
 * The console's app shell (W1-5): fetch the three read routes every 15
 * seconds, build W1-2's view model, and render the control room (three columns from 1280px, two
 * below that), or the pager below 760px wide (W1-6).
 *
 * The shell holds the last good snapshot and never blanks it. When the feed is
 * lost (30 s without a successful fetch, or data over 3 minutes old) it keeps
 * showing that snapshot, struck through and desaturated, with "running?" for
 * runs it can no longer vouch for.
 *
 * Every URL is relative to the page and nothing here depends on Cloudflare, so
 * the same build reads the orchestrator or a host's snapshot feed (ADR-012).
 * Run data reaches the page only through `el()`. Nothing approves or merges:
 * every action except Stop is a link out to GitHub.
 */
import { runsChart } from "./chart.js";
import { loadVersion, versionFooter, type VersionInfo } from "./version.js";
import { getFactory, getRuns, getWaiting, type Factory, type Fetch, type Run, type Runs, type Waiting } from "./api.js";
import {
  alarmCard,
  apiEquivalentCap,
  bulletBar,
  feedStatus,
  issueRef,
  issueToken,
  issueTokenWithHover,
  logView,
  QUEUE_URL,
  queuedHover,
  runHover,
  statusGlyph,
  stopSequence,
  textLink,
  subscriptionBlock,
  useBySource,
  usd,
  type BulletZone,
  type LogStepData,
  type WaitReason,
} from "./components.js";
import { append, el, svg, type Child } from "./dom.js";
import { limitUsd, spendGauge, spendStrip } from "./gauge.js";
import { createStopController, feedStops, type StopView } from "./stop.js";
import {
  costView,
  dayStart,
  duration,
  feedState,
  nextView,
  nowView,
  pauseText,
  runsView,
  shareView,
  spendView,
  subscriptionView,
  clock,
  waitingView,
  type FeedState,
} from "./view.js";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

/** How often the shell fetches the three read routes. */
export const REFRESH_MS = 15 * SECOND;
/** How often the shell checks the feed state and ticks the "FEED LOST" clock. */
export const TICK_MS = SECOND;
/** Below this width the console renders the pager (spec 0002, Two products). */
export const PAGER_QUERY = "(max-width: 759.98px)";
/** From this width the control room has three columns; between the pager and this it has two. */
export const WIDE_QUERY = "(min-width: 1280px)";
/** The runs table shows this many rows; the rest link out as "N more today". */
export const RUN_ROWS = 10;
/** Next shows this many queued issues; the rest link out as "N more queued". */
export const NEXT_ROWS = 8;
/**
 * Where "All runs" and "N more today" go: the operator's pull requests on
 * GitHub, newest first. The route contract has no URL for run history yet.
 */
export const RUNS_URL = "https://github.com/pulls?q=is%3Apr+involves%3A%40me+sort%3Acreated-desc";

export type Snapshot = { waiting: Waiting; runs: Runs; factory: Factory };

export type Layout = "desktop" | "pager";
/** The control room's columns: three at 1280px and up, two (tablet widths) below that. */
export type Columns = "three" | "two";

/**
 * The control room's grid. Each track is a fixed width or a share of what's
 * left, never less than `min`. Two columns: Waiting on you with Spend today
 * under it, then the runs column. Three: Waiting (400px), runs, Spend (320px).
 */
export const SHELL = {
  pad: 28,
  gap: 20,
  tracks: {
    three: [{ part: "waiting", px: 400 }, { part: "runs", fr: 1, min: 0 }, { part: "spend", px: 320 }],
    two: [{ part: "side", fr: 2, min: 300 }, { part: "runs", fr: 3, min: 0 }],
  },
} as const;

type Track = { part: string; px?: number; fr?: number; min?: number };

const trackCss = (t: Track) => (t.px !== undefined ? `${t.px}px` : `minmax(${t.min}px, ${t.fr}fr)`);

/** The grid-template-columns value for `columns`. */
export function shellTemplate(columns: Columns): string {
  return (SHELL.tracks[columns] as readonly Track[]).map(trackCss).join(" ");
}

/** Which columns a viewport `width` px wide gets: "pager" below 760px, as `PAGER_QUERY` and `WIDE_QUERY` say. */
export function columnsAt(width: number): Columns | "pager" {
  return width < 760 ? "pager" : width >= 1280 ? "three" : "two";
}

/**
 * Where each column's box sits (px from the page's left edge) in a viewport
 * `width` px wide: fixed tracks first, then the shares of what's left, any
 * track under its minimum held at the minimum and the rest re-shared.
 */
export function shellBoxes(columns: Columns, width: number): Record<string, { left: number; right: number }> {
  const tracks = SHELL.tracks[columns] as readonly Track[];
  const sizes = new Map<Track, number>();
  let free = width - 2 * SHELL.pad - (tracks.length - 1) * SHELL.gap;
  for (const t of tracks) if (t.px !== undefined) (sizes.set(t, t.px), (free -= t.px));
  let flex = tracks.filter((t) => t.px === undefined);
  for (;;) {
    const total = flex.reduce((n, t) => n + t.fr!, 0);
    const held = flex.filter((t) => (free * t.fr!) / total < t.min!);
    if (held.length === 0) {
      for (const t of flex) sizes.set(t, (free * t.fr!) / total);
      break;
    }
    for (const t of held) (sizes.set(t, t.min!), (free -= t.min!));
    flex = flex.filter((t) => !held.includes(t));
    if (flex.length === 0) break;
  }
  const boxes: Record<string, { left: number; right: number }> = {};
  let x = SHELL.pad;
  for (const t of tracks) {
    boxes[t.part] = { left: x, right: x + sizes.get(t)! };
    x += sizes.get(t)! + SHELL.gap;
  }
  return boxes;
}

// ---- Styling ---------------------------------------------------------------

/** Sets CSS properties through the CSSOM, which the CSP allows (it blocks `style` attributes). */
function css<T extends HTMLElement | SVGElement>(node: T, props: Record<string, string>): T {
  for (const [name, value] of Object.entries(props)) node.style.setProperty(name, value);
  return node;
}

const MONO = { "font-family": "var(--font-mono)", "font-size": "12px" };

/** A value that may be stale while the feed is lost: struck through, as `oc-lamp--stale`. */
function stale<T extends HTMLElement>(node: T, lost: boolean): T {
  if (lost) {
    node.classList.add("oc-stale");
    css(node, { "text-decoration": "line-through", "text-decoration-color": "var(--stopped)", color: "var(--text-3)" });
  }
  return node;
}

function degraded<T extends HTMLElement>(node: T, lost: boolean): T {
  if (lost) node.classList.add("oc-degraded");
  return node;
}

const mono = (text: string, color = "var(--text-2)") => css(el("span", {}, text), { ...MONO, color });

// ---- Header ----------------------------------------------------------------

/** Every repo the feed mentions: runs, waiting items, the queue and active milestones. */
export function repoCount(s: Snapshot): number {
  const repos = new Set<string>();
  for (const r of s.runs.runs) repos.add(r.repo);
  for (const i of s.waiting.items) repos.add(i.repo);
  for (const q of s.factory.queue) repos.add(q.repo);
  for (const m of s.factory.milestones) repos.add(m.repo);
  return repos.size;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function header(s: Snapshot | null, feed: FeedState, layout: Layout): HTMLElement {
  const lost = feed.state === "lost";
  const pager = layout === "pager";
  const name = css(el("span", {}, "Operator console"), {
    "font-size": pager ? "17px" : "20px",
    "font-weight": "600",
    "letter-spacing": pager ? "-.3px" : "-.4px",
  });
  const right = css(el("div", {}), { "margin-left": "auto", display: "flex", "align-items": "center", gap: "14px" });
  const head = css(el("header", { class: "oc-header" }, name), {
    display: "flex",
    "align-items": "center",
    "flex-wrap": pager ? "nowrap" : "wrap",
    gap: pager ? "10px" : "8px 16px",
    padding: pager ? "18px 16px 14px" : "16px 28px",
    "border-bottom": "1px solid var(--seam)",
    "box-shadow": "0 1px 0 rgba(255,255,255,.05)",
  });

  if (s && layout === "desktop") {
    const scope = `${plural(repoCount(s), "REPO", "REPOS")} · ${plural(s.factory.milestones.length, "WAVE", "WAVES")} ACTIVE`;
    append(head, css(el("span", { class: "oc-cap", attrs: { "data-part": "scope" } }, scope), { "margin-left": "8px" }));
    const figure = (label: string, value: string, part: string) => {
      const b = css(el("b", {}, value), { color: "var(--text-1)", "font-weight": "500" });
      return stale(css(el("span", { attrs: { "data-part": part } }, `${label} `, b), { ...MONO, color: "var(--text-2)" }), lost);
    };
    append(
      right,
      figure("slots", `${s.factory.slots.used}/${s.factory.slots.cap}`, "slots"),
      figure("merged today", String(s.factory.mergedToday), "merged"),
    );
  }
  append(right, feedStatus(feed, { clock: true }));
  if (s) append(right, css(mono(`@${s.factory.operator.login}`, "var(--text-3)"), pager ? { "font-size": "11px" } : {}));
  append(head, right);
  return head;
}

// ---- Banner row ------------------------------------------------------------

function lamp(label: string, value: string): HTMLElement {
  return css(
    el(
      "div",
      { class: "oc-lamp oc-lamp--caution" },
      el("span", { class: "oc-lamp__label" }, label),
      el("span", { class: "oc-lamp__value" }, value),
    ),
    { flex: "none", "justify-content": "center", padding: "10px 16px" },
  );
}

/**
 * The factory-wide conditions under the header: the queue paused for spend,
 * and the feed lost. Null when neither holds.
 */
export function bannerRow(s: Snapshot | null, feed: FeedState, layout: Layout = "desktop"): HTMLElement | null {
  const spendPaused = s !== null && s.factory.spend.paused;
  const lost = feed.state === "lost";
  if (!spendPaused && !lost) return null;

  const lamps: HTMLElement[] = [];
  const message = css(el("div", { attrs: { role: "status" } }), {
    flex: "1",
    display: "flex",
    "flex-wrap": "wrap",
    "align-items": "center",
    gap: "8px 12px",
    padding: "8px 16px",
    "border-radius": "6px",
    background: "var(--well)",
    "box-shadow": "inset 0 0 0 1px rgba(255,181,71,.45)",
  });

  if (spendPaused && s) {
    const { spend, pause } = s.factory;
    lamps.push(lamp("▲ QUEUE", "paused for spend"));
    const at = pause?.reason === "spend" ? ` at ${clock(pause.since)}` : "";
    append(
      message,
      css(
        el(
          "span",
          {},
          `Daily limit of ${limitUsd(spend.limitUsd)} reached${at}. No new runs start until the reset at ${clock(spend.resetsAt)} or until the limit is raised.`,
        ),
        { "font-size": "14px" },
      ),
    );
  }
  if (lost) {
    if (!spendPaused) lamps.push(lamp("▲ FEED", "lost"));
    const since = feed.lastFreshAt === null ? "No update has arrived yet" : `Showing the last update from ${clock(feed.lastFreshAt)}`;
    const stop = s?.factory.stopAvailable ? " · Stop still works" : "";
    append(message, css(el("span", { attrs: { "data-part": "feed-note" } }, `${since}${stop}`), { ...MONO, color: "var(--text-3)", "margin-left": "auto" }));
  }

  return css(el("div", { class: "oc-banner", attrs: { "data-part": "banner" } }, ...lamps, message), {
    margin: layout === "pager" ? "12px 16px 0" : "16px 28px 0",
    display: "flex",
    gap: "12px",
    "align-items": "stretch",
  });
}

// ---- Sections --------------------------------------------------------------

function sectionHead(id: string, title: string, ...rest: Child[]): HTMLElement {
  const h2 = css(el("h2", { attrs: { id } }, title), { margin: "0", "font-size": "16px", "font-weight": "600" });
  return css(el("div", {}, h2, ...rest), { display: "flex", "align-items": "baseline", gap: "8px" });
}

function section(id: string, part: string, ...children: Child[]): HTMLElement {
  return css(el("section", { attrs: { "aria-labelledby": id, "data-section": part } }, ...children), {
    display: "flex",
    "flex-direction": "column",
    gap: "12px",
    "min-width": "0",
  });
}

function checkGlyph(): SVGElement {
  return svg(
    "svg",
    { viewBox: "0 0 16 16", width: 20, height: 20, "aria-hidden": "true" },
    svg("path", { d: "M3 8.5 6.5 12 13 4.5", fill: "none", stroke: "currentColor", "stroke-width": "2" }),
  );
}

/** Waiting on you: alarm cards, or the empty well. */
function waitingSection(s: Snapshot, feed: FeedState, now: number, layout: Layout): HTMLElement {
  const lost = feed.state === "lost";
  const view = waitingView(s.waiting, s.factory);
  const count = lost
    ? mono(`${view.count} · last known`, "var(--text-3)")
    : mono(String(view.count), view.count > 0 ? "var(--blocked)" : "var(--text-3)");
  count.setAttribute("data-part", "waiting-count");
  const head = sectionHead(
    `oc-waiting-h-${layout}`,
    "Waiting on you",
    count,
    layout === "desktop" && view.count > 1 && !lost
      ? css(el("span", { class: "oc-cap" }, view.cards.some((c) => "position" in c && c.position !== undefined) ? "IN PRIORITY ORDER" : "OLDEST FIRST IN EACH KIND"), { "margin-left": "auto" })
      : null,
  );

  if (view.count === 0) {
    const well = css(
      el(
        "div",
        { class: "oc-well", attrs: { "data-part": "waiting-empty" } },
        css(el("span", {}, checkGlyph()), { color: "var(--merged)" }),
        css(el("div", {}, "Line running normally"), { "font-size": "16px", "font-weight": "600" }),
        css(el("div", { class: "oc-alarm__meta" }, `No blocked runs, approvals or failures. ${view.mergedToday} merged today.`), {}),
      ),
      { padding: "20px", display: "flex", "flex-direction": "column", "align-items": "center", gap: "8px", "text-align": "center" },
    );
    return section(`oc-waiting-h-${layout}`, "waiting", head, degraded(well, lost));
  }

  const cards = view.cards.map((c) =>
    degraded(alarmCard(c, { now, density: layout === "pager" ? "compact" : "full" }), lost),
  );
  return section(`oc-waiting-h-${layout}`, "waiting", head, ...cards);
}

/** "standard-medium" → "standard-med", as the reference rows shorten it. */
export function shortProfile(profile: string): string {
  return profile.replace(/-medium$/, "-med");
}

/** A run's elapsed time: to `endedAt`, or to `asOf` while it runs. */
function elapsedMinutes(run: Run, asOf: number): number {
  const end = run.endedAt === null ? asOf : Date.parse(run.endedAt);
  return (end - Date.parse(run.startedAt)) / MINUTE;
}

/** The runs grid's fixed column widths in px; the issue column comes from its longest label and the title is flexible. */
export const RUN_COLUMNS = { state: 96, elapsed: 64, profile: 172, cost: 60, links: 84, stop: 128 } as const;
/** The title never gets less than this; the table scrolls sideways in a narrower column instead of squeezing it away. */
export const TITLE_MIN = 160;
const GRID_GAP = 10;
const GRID_PAD = 14;
/** The px per `ch` the issue column is sized from (the mono face at 12px). */
const CH_PX = 7.5;

/** The runs grid. Every row is its own grid, so the issue column is one width for the whole table, from its longest label. */
function columns(issueCh: number): string {
  const c = RUN_COLUMNS;
  return `${c.state}px max(52px, ${issueCh + 2}ch) minmax(${TITLE_MIN}px, 1fr) ${c.elapsed}px ${c.profile}px ${c.cost}px ${c.links}px ${c.stop}px`;
}

/** Where each column's box sits (px from the table's left edge) in a column `available` px wide. */
export function runsLayout(issueCh: number, available: number): { boxes: Array<{ left: number; right: number }>; tableWidth: number } {
  const c = RUN_COLUMNS;
  const issue = Math.max(52, (issueCh + 2) * CH_PX);
  const fixed = c.state + issue + c.elapsed + c.profile + c.cost + c.links + c.stop;
  const tableWidth = Math.max(available, fixed + TITLE_MIN + 7 * GRID_GAP + 2 * GRID_PAD);
  const title = tableWidth - fixed - 7 * GRID_GAP - 2 * GRID_PAD;
  const widths = [c.state, issue, title, c.elapsed, c.profile, c.cost, c.links, c.stop];
  let x = GRID_PAD;
  const boxes = widths.map((w) => {
    const box = { left: x, right: x + w };
    x += w + GRID_GAP;
    return box;
  });
  return { boxes, tableWidth };
}

function gridRow(cells: Child[], issueCh: number, props: Record<string, string>): HTMLElement {
  const c = RUN_COLUMNS;
  const fixed = c.state + c.elapsed + c.profile + c.cost + c.links + c.stop + TITLE_MIN + 7 * GRID_GAP + 2 * GRID_PAD;
  return css(el("div", { attrs: { role: "row" } }, ...cells), {
    display: "grid",
    "grid-template-columns": columns(issueCh),
    "min-width": `calc(${fixed}px + max(52px, ${issueCh + 2}ch))`,
    "box-sizing": "border-box",
    gap: `${GRID_GAP}px`,
    "align-items": "center",
    padding: `0 ${GRID_PAD}px`,
    "border-bottom": "1px solid var(--seam)",
    ...props,
  });
}

const cell = (...children: Child[]) => el("span", { attrs: { role: "cell" } }, ...children);

function waitReasons(s: Snapshot, run: Run): WaitReason[] {
  const q = s.factory.queue.find((x) => x.repo === run.repo && x.issue.number === run.issue.number);
  return q ? q.reasons : [];
}

/**
 * What sits under a run while it stops or after it did: the stop log, and one
 * line for what the log can't say: the error from a failed request, or that
 * the stop was sent while the feed is lost.
 */
function stopDetail(run: Run, lost: boolean, stops: StopView): { steps: LogStepData[]; note: string | null } {
  const showLog = run.stopSteps.length > 0 && (run.state === "running" || run.state === "stopped");
  const steps = showLog ? stopSequence(run, { feedLost: lost }) : [];
  const error = run.state === "running" ? stops.error(run) : null;
  // A pending log step already says it confirms when the feed returns.
  const waits = lost && stops.pending(run) && !steps.some((step) => step.result === "pending");
  return { steps, note: error ?? (waits ? "Stop sent. It confirms when the feed returns." : null) };
}

/** A line of text for a run's stop: an error in the failed colour. */
function stopNote(text: string, error: boolean): HTMLElement {
  return css(el("span", { attrs: { "data-part": "stop-note-text" } }, text), {
    ...MONO,
    color: error ? "var(--failed)" : "var(--text-2)",
    "overflow-wrap": "anywhere",
  });
}

/** One desktop run row, plus its stop log when a stop is under way or done. */
function runRow(s: Snapshot, run: Run, feed: FeedState, now: number, issueCh: number, stops: StopView): HTMLElement[] {
  const lost = feed.state === "lost";
  const running = run.state === "running";
  // While lost, a running run's elapsed time is only known up to the last fresh data.
  const asOf = lost && feed.lastFreshAt !== null ? feed.lastFreshAt : now;
  const dim = running ? "var(--text-2)" : "var(--text-3)";

  const glyph = statusGlyph(run.state, running && lost ? "running?" : run.state);
  const token = css(cell(issueTokenWithHover(runHover(run, asOf, waitReasons(s, run)))), { "justify-self": "start" });

  const title = css(cell(run.issue.title), {
    "min-width": "0",
    "font-size": "13px",
    "white-space": "nowrap",
    overflow: "hidden",
    "text-overflow": "ellipsis",
    color: running ? "var(--text-1)" : "var(--text-2)",
  });
  title.setAttribute("title", run.issue.title);
  title.setAttribute("tabindex", "0");
  title.classList.add("oc-runtitle");
  if (run.escalated) {
    append(title, " ", css(el("span", { attrs: { "data-part": "escalated" } }, "▲ escalated"), {
      color: "var(--blocked)",
      "font-family": "var(--font-mono)",
      "font-size": "11px",
    }));
  }

  const elapsed = css(cell(duration(elapsedMinutes(run, asOf))), { ...MONO, color: dim });
  const profileText =
    run.state === "stopped" && run.stoppedBy !== null
      ? `@${run.stoppedBy}${run.stoppedAt === null ? "" : ` ${clock(run.stoppedAt)}`}`
      : `${shortProfile(run.profile)} · ${run.model}`;
  const profile = css(cell(profileText), {
    "font-family": "var(--font-mono)",
    "font-size": "11.5px",
    color: dim,
    "white-space": "nowrap",
    overflow: "hidden",
    "text-overflow": "ellipsis",
  });
  profile.setAttribute("data-part", "profile");
  const cost = css(cell(run.costUsd === null ? "·" : usd(run.costUsd)), {
    ...MONO,
    "text-align": "right",
    color: running ? "var(--text-1)" : "var(--text-2)",
  });

  const links = css(cell(), { display: "flex", gap: "8px" });
  const linkList = [
    run.prUrl ? textLink("PR", run.prUrl) : textLink("Issue", run.issue.url),
    textLink("Log", run.logUrl, { log: true }),
  ];
  for (const a of linkList) if (a) append(links, css(a, MONO));

  let stop: Child = cell();
  if (running && s.factory.stopAvailable) {
    const button = stops.control(run);
    css(button, { height: "32px", padding: "0 12px 0 9px", "font-size": "13px" });
    stop = css(cell(button), { "justify-self": "end" });
  }

  if (running) {
    stale(elapsed, lost);
    stale(cost, lost);
  }

  const row = gridRow([cell(glyph), token, title, elapsed, profile, cost, links, stop], issueCh, {
    height: running ? "52px" : "44px",
    ...(running ? { background: "rgba(61,139,255,.06)" } : {}),
  });
  row.setAttribute("data-run", run.id);
  row.setAttribute("data-state", run.state);

  const out = [row];
  const { steps, note } = stopDetail(run, lost, stops);
  if (steps.length > 0 || note !== null) {
    const log = steps.length > 0 ? logView(steps) : null;
    if (log) css(log, { "font-size": "11.5px", margin: "8px 14px 8px auto", width: "340px" });
    const noteCell =
      note === null
        ? null
        : css(el("div", { attrs: { role: "cell" } }, stopNote(note, stops.error(run) !== null)), { flex: "1", padding: "8px 14px", "min-width": "0" });
    const logCell = log ? css(el("div", { attrs: { role: "cell" } }, log), { display: "flex", flex: noteCell ? "none" : "1" }) : null;
    out.push(
      css(el("div", { attrs: { role: "row", "data-part": log ? "stop-log" : "stop-note" } }, noteCell, logCell), {
        display: "flex",
        "align-items": "center",
        "border-bottom": "1px solid var(--seam)",
      }),
    );
  }
  return out;
}

/** "9 merged · 1 failed · 1 stopped in the last 24 h. Older runs are in GitHub." */
function runsSummary(runs: Run[]): string {
  const count = (state: Run["state"]) => runs.filter((r) => r.state === state).length;
  const parts = [`${count("merged")} merged`, `${count("failed")} failed`, `${count("stopped")} stopped`];
  return `${parts.join(" · ")} in the last 24 h. Older runs are in GitHub.`;
}

/** The runs table: newest first, the first `RUN_ROWS`, then "N more today". */
export function runsSection(s: Snapshot, feed: FeedState, now: number, stops: StopView = feedStops): HTMLElement {
  const lost = feed.state === "lost";
  const runs = runsView(s.runs);
  const cap = lost && feed.lastFreshAt !== null ? `LAST KNOWN · ${clock(feed.lastFreshAt)}` : "LAST 24 H · NEWEST FIRST";
  const allRuns = textLink("All runs", RUNS_URL);
  if (allRuns) css(allRuns, { ...MONO, "margin-left": "auto" });
  const head = sectionHead("oc-runs-h", "Runs", el("span", { class: "oc-cap" }, cap), allRuns);

  const panel = css(el("div", { class: "oc-panel", attrs: { role: "table", "aria-labelledby": "oc-runs-h" } }), {
    position: "relative",
    "overflow-x": "auto",
  });
  const caps = ["STATE", "ISSUE", "TITLE", "ELAPSED", "PROFILE · MODEL", "COST", "LINKS", ""].map((t, i) => {
    const c = css(el("span", { class: "oc-cap", attrs: { role: "columnheader" } }, t === "COST" ? apiEquivalentCap("API COST", { edge: "right" }) : t), {
      "min-width": "0",
      overflow: "hidden",
      "white-space": "nowrap",
      "text-overflow": "ellipsis",
    });
    return i === 5 ? css(c, { "text-align": "right" }) : c;
  });
  const shown = runs.slice(0, RUN_ROWS);
  const hidden = runs.slice(RUN_ROWS);
  const issueCh = Math.max(0, ...shown.map((r) => issueRef(r.repo, r.issue.number).length));
  append(panel, gridRow(caps, issueCh, { padding: "8px 14px" }));
  for (const run of shown) append(panel, ...runRow(s, run, feed, now, issueCh, stops));
  if (shown.length === 0) {
    append(panel, css(el("div", { class: "oc-alarm__meta" }, "No runs in the last 24 hours."), { padding: "14px" }));
  }

  const rest: Child[] = [];
  if (hidden.length > 0) {
    const start = dayStart(s.factory.spend.resetsAt);
    const today = hidden.every((r) => Date.parse(r.startedAt) >= start);
    const more = textLink(`${hidden.length} more ${today ? "today" : "in the last 24 h"}`, RUNS_URL);
    if (more) rest.push(css(more, { ...MONO, "align-self": "flex-start" }));
  }
  rest.push(el("span", { class: "oc-alarm__meta" }, runsSummary(runs)));

  return section("oc-runs-h", "runs", head, degraded(runsChart(s.runs, now), lost), degraded(panel, lost), ...rest);
}

const COST_ZONE: Partial<Record<Run["state"], BulletZone>> = {
  failed: "failed",
  "in review": "approval",
  blocked: "blocked",
  merged: "merged",
  stopped: "stopped",
};

/** Spend today: the gauge, then cost by run today. */
function spendSection(s: Snapshot, feed: FeedState, now: number): HTMLElement {
  const lost = feed.state === "lost";
  const view = spendView(s.factory, now);
  const gauge = degraded(spendGauge(view), lost);
  // The component's own 300px is for the preview; here the gauge fills its column and its face scales with it.
  css(gauge, { width: "auto" });

  const costs = costView(s.runs, s.factory);
  const byRun = css(el("div", { class: "oc-panel", attrs: { "data-part": "by-run" } }, apiEquivalentCap("API-EQUIVALENT BY RUN TODAY")), {
    padding: "14px",
    display: "flex",
    "flex-direction": "column",
    gap: "10px",
  });
  const max = costs.top[0]?.costUsd ?? 0;
  // Each bar is its own grid: one label width for all, so the fills share a scale.
  const labelCh = Math.max(0, ...costs.top.map((t) => issueRef(t.run.repo, t.run.issue.number).length));
  for (const { run, costUsd } of costs.top) {
    const zone = COST_ZONE[run.state];
    const bar = bulletBar(issueRef(run.repo, run.issue.number), usd(costUsd), { value: max > 0 ? costUsd / max : 0, ...(zone ? { zone } : {}) });
    css(bar, { "grid-template-columns": `max(52px, ${labelCh + 2}ch) 1fr 52px` });
    append(byRun, bar);
  }
  if (costs.runs.length === 0) append(byRun, el("span", { class: "oc-alarm__meta" }, "No runs today."));
  if (costs.more.count > 0) {
    append(byRun, el("span", { class: "oc-alarm__meta" }, `+ ${costs.more.count} more · ${usd(costs.more.usd)} total`));
  }
  if (costs.mismatch) {
    append(
      byRun,
      css(el("span", { class: "oc-alarm__meta", attrs: { "data-part": "cost-mismatch" } }, `runs add up to ${usd(costs.runsTotalUsd)}; the gauge says ${usd(costs.todayUsd)}`), {
        color: "var(--blocked)",
      }),
    );
  }

  const subscription = degraded(subscriptionBlock(subscriptionView(s.factory, now)), lost);
  const shares = useBySource(shareView(s.factory));
  return section("oc-spend-h", "spend", sectionHead("oc-spend-h", "Spend today"), gauge, subscription, shares && degraded(shares, lost), degraded(byRun, lost));
}

// ---- Now and Next ----------------------------------------------------------

/** The source's name on a combined feed, as a quiet tag. */
function sourceTag(source: string | null | undefined): HTMLElement | null {
  return source ? el("span", { class: "oc-tag oc-tag--quiet", attrs: { "data-part": "source" } }, source) : null;
}

const CLIP = { "white-space": "nowrap", overflow: "hidden", "text-overflow": "ellipsis", "min-width": "0" };

/**
 * One running run: state, issue, source, title, profile, elapsed and cost so
 * far. On the pager it wraps to two lines. Read-only: Stop lives on the run's
 * row under Runs.
 */
function nowRow(s: Snapshot, run: Run, feed: FeedState, now: number, layout: Layout): HTMLElement {
  const lost = feed.state === "lost";
  const asOf = lost && feed.lastFreshAt !== null ? feed.lastFreshAt : now;
  const pagerLayout = layout === "pager";
  const glyph = statusGlyph(run.state, lost ? "running?" : run.state);
  const token = pagerLayout
    ? issueToken(run.issue, run.state, run.repo)
    : css(issueTokenWithHover(runHover(run, asOf, waitReasons(s, run))), { "justify-self": "start" });
  const title = css(el("span", { attrs: { title: run.issue.title, "data-part": "title" } }, run.issue.title), {
    "font-size": pagerLayout ? "14px" : "13px",
    color: "var(--text-1)",
    ...(pagerLayout ? WRAP : { ...CLIP, flex: "1" }),
  });
  const profile = css(el("span", { attrs: { "data-part": "profile" } }, `${shortProfile(run.profile)} · ${run.model}`), {
    ...MONO,
    "font-size": "11.5px",
    color: "var(--text-2)",
    ...CLIP,
  });
  const elapsed = stale(css(el("span", { attrs: { "data-part": "elapsed" } }, duration(elapsedMinutes(run, asOf))), { ...MONO, color: "var(--text-2)" }), lost);
  const cost = stale(
    css(el("span", { attrs: { "data-part": "cost" } }, run.costUsd === null ? "·" : usd(run.costUsd)), { ...MONO, color: "var(--text-1)" }),
    lost,
  );
  const props = { "data-now": run.id, "data-state": run.state };

  if (pagerLayout) {
    const figures = css(el("span", { attrs: { "data-part": "figures" } }, elapsed, " · ", cost), { "margin-left": "auto", "white-space": "nowrap" });
    const top = css(el("div", {}, glyph, token, sourceTag(run.source), figures), { display: "flex", "align-items": "center", gap: "8px" });
    return css(el("div", { attrs: props }, top, title, profile), {
      padding: "12px",
      display: "flex",
      "flex-direction": "column",
      gap: "8px",
      "border-bottom": "1px solid var(--seam)",
    });
  }
  return css(el("div", { attrs: props }, glyph, token, sourceTag(run.source), title, profile, elapsed, cost), {
    display: "flex",
    "align-items": "center",
    gap: "12px",
    padding: "0 14px",
    height: "44px",
    background: "rgba(61,139,255,.06)",
    "border-bottom": "1px solid var(--seam)",
  });
}

/** Now: each running run, or "Nothing running" with why nothing starts when paused. */
export function nowSection(s: Snapshot, feed: FeedState, now: number, layout: Layout): HTMLElement {
  const lost = feed.state === "lost";
  const pagerLayout = layout === "pager";
  const view = nowView(s.runs, s.factory);
  const id = `oc-now-h-${layout}`;
  const count = mono(String(view.running.length), view.running.length > 0 ? "var(--running)" : "var(--text-3)");
  count.setAttribute("data-part", "now-count");
  const heading = pagerLayout ? pagerHead : sectionHead;
  const head = heading(id, "Now", count);

  const panel = css(el("div", { class: "oc-panel", attrs: { "data-part": "now" } }), { display: "flex", "flex-direction": "column" });
  if (view.running.length > 0) {
    for (const run of view.running) append(panel, nowRow(s, run, feed, now, layout));
  } else {
    const lines: Child[] = [css(el("span", { attrs: { "data-part": "now-empty" } }, "Nothing running"), { "font-size": "14px", color: "var(--text-1)" })];
    for (const { source, pause } of view.pauses) {
      const who = source === null ? "Queue" : source;
      lines.push(el("span", { class: "oc-alarm__meta", attrs: { "data-part": "now-pause" } }, `${who} ${pauseText(pause)}`));
    }
    append(panel, css(el("div", {}, ...lines), { padding: "12px 14px", display: "flex", "flex-direction": "column", gap: "4px" }));
  }
  const body = degraded(panel, lost);
  return pagerLayout ? pagerSection(id, "now", "16px 16px 4px", head, body) : section(id, "now", head, body);
}

/** One queued issue: issue, source, title, and its first reason in words. */
function nextRow(entry: ReturnType<typeof nextView>[number], layout: Layout): HTMLElement {
  const pagerLayout = layout === "pager";
  const { item } = entry;
  const token = pagerLayout
    ? issueToken(item.issue, "queued", item.repo)
    : css(issueTokenWithHover(queuedHover(item), { badge: false }), { "justify-self": "start" });
  const title = css(el("span", { attrs: { title: item.issue.title, "data-part": "title" } }, item.issue.title), {
    "font-size": pagerLayout ? "14px" : "13px",
    color: "var(--text-2)",
    ...(pagerLayout ? WRAP : { ...CLIP, flex: "1" }),
  });
  const reasonLine = entry.reason === null ? null : `${entry.reason}${entry.more > 0 ? ` · +${entry.more} more` : ""}`;
  const reason = reasonLine
    ? css(el("span", { attrs: { "data-part": "reason", title: item.reasons.map((r) => r.detail).join("; ") } }, reasonLine), {
        ...MONO,
        "font-size": "11.5px",
        color: "var(--text-2)",
        ...(pagerLayout ? WRAP : { ...CLIP, "max-width": "46%" }),
      })
    : null;
  const props = { "data-queued": `${item.repo}#${item.issue.number}` };
  if (pagerLayout) {
    const top = css(el("div", {}, statusGlyph("queued"), token, sourceTag(entry.source)), { display: "flex", "align-items": "center", gap: "8px" });
    return css(el("div", { attrs: props }, top, title, reason), {
      padding: "12px",
      display: "flex",
      "flex-direction": "column",
      gap: "6px",
      "border-bottom": "1px solid var(--seam)",
    });
  }
  return css(el("div", { attrs: props }, token, sourceTag(entry.source), title, reason), {
    display: "flex",
    "align-items": "center",
    gap: "12px",
    padding: "0 14px",
    height: "44px",
    "border-bottom": "1px solid var(--seam)",
  });
}

/** Next: `factory.queue` in order, each with its first reason. */
export function nextSection(s: Snapshot, feed: FeedState, layout: Layout): HTMLElement {
  const lost = feed.state === "lost";
  const pagerLayout = layout === "pager";
  const entries = nextView(s.runs, s.waiting, s.factory);
  const id = `oc-next-h-${layout}`;
  const count = mono(String(entries.length), "var(--text-3)");
  count.setAttribute("data-part", "next-count");
  const head = (pagerLayout ? pagerHead : sectionHead)(id, "Next", count);

  const panel = css(el("div", { class: "oc-panel", attrs: { "data-part": "next" } }), { display: "flex", "flex-direction": "column" });
  for (const entry of entries.slice(0, NEXT_ROWS)) append(panel, nextRow(entry, layout));
  if (entries.length === 0) {
    append(panel, css(el("span", { class: "oc-alarm__meta", attrs: { "data-part": "next-empty" } }, "Nothing queued."), { padding: "12px 14px" }));
  }
  const hidden = entries.length - NEXT_ROWS;
  const more = hidden > 0 ? textLink(`${hidden} more queued`, QUEUE_URL) : null;
  if (more) css(more, { ...MONO, "align-self": "flex-start" });
  const body = degraded(panel, lost);
  return pagerLayout ? pagerSection(id, "next", "4px 16px", head, body, more) : section(id, "next", head, body, more);
}

// ---- Layouts ---------------------------------------------------------------

function page(...children: Child[]): HTMLElement {
  return css(el("div", { class: "oc-page" }, ...children), {
    "min-height": "100vh",
    "box-sizing": "border-box",
    background: "linear-gradient(180deg, var(--chassis-top), var(--chassis-bottom) 22%)",
    color: "var(--text-1)",
    "font-family": "var(--font-sans)",
    display: "flex",
    "flex-direction": "column",
  });
}

function waitingForFeed(feed: FeedState): HTMLElement {
  const text = feed.state === "lost" ? "No update from the feed yet." : "Connecting to the feed…";
  return css(el("p", { class: "oc-alarm__meta", attrs: { "data-part": "connecting" } }, text), { padding: "24px 28px", margin: "0" });
}

/**
 * The control room: header, banner row, then the columns. At 1280px and up:
 * Waiting on you (400px), the runs column (fluid: Now, Next, Runs) and Spend
 * today (320px). Below that, down to the pager: Waiting on you with Spend today
 * under it, and the runs column beside them.
 */
export function renderDesktop(s: Snapshot | null, feed: FeedState, now: number, stops: StopView = feedStops, columns: Columns = "three"): HTMLElement {
  const root = page(header(s, feed, "desktop"), bannerRow(s, feed, "desktop"));
  root.setAttribute("data-layout", "desktop");
  root.setAttribute("data-columns", columns);
  if (s === null) {
    append(root, waitingForFeed(feed));
    return root;
  }
  // Now and Next sit at the top of the runs column, above the runs table.
  const runsColumn = css(
    el("div", { attrs: { "data-part": "runs-column" } }, nowSection(s, feed, now, "desktop"), nextSection(s, feed, "desktop"), runsSection(s, feed, now, stops)),
    { display: "flex", "flex-direction": "column", gap: "20px", "min-width": "0" },
  );
  const waiting = waitingSection(s, feed, now, "desktop");
  const spend = spendSection(s, feed, now);
  const children =
    columns === "three"
      ? [waiting, runsColumn, spend]
      : [css(el("div", { attrs: { "data-part": "side-column" } }, waiting, spend), { display: "flex", "flex-direction": "column", gap: "20px", "min-width": "0" }), runsColumn];
  append(
    root,
    css(el("div", { attrs: { "data-part": "columns" } }, ...children), {
      flex: "1",
      padding: `20px ${SHELL.pad}px`,
      display: "grid",
      "grid-template-columns": shellTemplate(columns),
      gap: `${SHELL.gap}px`,
      "align-items": "start",
    }),
  );
  return root;
}

// ---- The pager -------------------------------------------------------------

/** The pager's section heading: 15px, as `pager.dc.html`. */
function pagerHead(id: string, title: string, ...rest: Child[]): HTMLElement {
  const head = sectionHead(id, title, ...rest);
  css(head.firstElementChild as HTMLElement, { "font-size": "15px" });
  return head;
}

function pagerSection(id: string, part: string, padding: string, ...children: Child[]): HTMLElement {
  return css(section(id, part, ...children), { padding, gap: "10px" });
}

/**
 * The pager's notice under the header: one well with plain lines, no lamps, so
 * it fits 390px. Null when neither the queue is paused for spend nor the feed lost.
 */
export function pagerNotice(s: Snapshot | null, feed: FeedState): HTMLElement | null {
  const spendPaused = s !== null && s.factory.spend.paused;
  const lost = feed.state === "lost";
  if (!spendPaused && !lost) return null;
  const lines: Child[] = [];
  if (spendPaused && s) {
    const { spend } = s.factory;
    lines.push(
      css(el("span", { attrs: { "data-part": "spend-note" } }, `▲ Queue paused for spend. Daily limit of ${limitUsd(spend.limitUsd)} reached; no new runs start until ${clock(spend.resetsAt)}.`), {
        color: "var(--text-1)",
      }),
    );
  }
  if (lost) {
    const since = feed.lastFreshAt === null ? "No update has arrived yet." : `Showing the last update from ${clock(feed.lastFreshAt)}.`;
    const stop = s?.factory.stopAvailable ? " Stop still works." : "";
    lines.push(el("span", { attrs: { "data-part": "feed-note" } }, `${since}${stop}`));
  }
  return css(el("div", { class: "oc-banner", attrs: { role: "status", "data-part": "banner" } }, ...lines), {
    margin: "12px 16px 0",
    padding: "10px 12px",
    "border-radius": "6px",
    background: "var(--well)",
    "box-shadow": "inset 0 0 0 1px rgba(255,181,71,.5)",
    "font-size": "13px",
    color: "var(--text-2)",
    display: "flex",
    "flex-direction": "column",
    gap: "4px",
  });
}

/** Waiting on you on the pager: compact alarm cards, or the healthy well. */
function pagerWaiting(s: Snapshot, feed: FeedState, now: number): HTMLElement {
  const lost = feed.state === "lost";
  const view = waitingView(s.waiting, s.factory);
  const count = lost
    ? mono(`${view.count} · stale`, "var(--text-3)")
    : view.count > 0
      ? mono(String(view.count), "var(--blocked)")
      : null;
  count?.setAttribute("data-part", "waiting-count");
  const head = pagerHead("oc-waiting-h-pager", "Waiting on you", count);

  if (view.count === 0) {
    const check = svg(
      "svg",
      { width: 28, height: 28, viewBox: "0 0 28 28", "aria-hidden": "true" },
      svg("circle", { cx: 14, cy: 14, r: 12, fill: "none", stroke: "var(--running)", "stroke-width": "1.5" }),
      svg("path", {
        d: "M8.5 14.5 12.5 18.5 19.5 10",
        fill: "none",
        stroke: "var(--running)",
        "stroke-width": "2",
        "stroke-linecap": "round",
        "stroke-linejoin": "round",
      }),
    );
    const well = css(
      el(
        "div",
        { class: "oc-well", attrs: { "data-part": "waiting-empty" } },
        check,
        css(el("span", {}, "Line running normally"), { "font-size": "16px", "font-weight": "500" }),
        stale(
          css(el("span", { attrs: { "data-part": "merged" } }, `No blocked runs, approvals or failures. ${view.mergedToday} merged today.`), {
            "font-size": "13px",
            color: "var(--text-2)",
          }),
          lost,
        ),
      ),
      { padding: "28px 16px", display: "flex", "flex-direction": "column", "align-items": "center", gap: "10px", "text-align": "center" },
    );
    return pagerSection("oc-waiting-h-pager", "waiting", "16px", head, degraded(well, lost));
  }

  const cards = view.cards.map((c) => degraded(alarmCard(c, { now, density: "compact" }), lost));
  return pagerSection("oc-waiting-h-pager", "waiting", "16px", head, ...cards);
}

const WRAP = { "overflow-wrap": "anywhere", "min-width": "0" };

/** "standard-medium · claude-sonnet-4.5 · budget 61%", or "escalated → …" for an escalated run. */
export function pagerProfileLine(run: Run): string {
  const parts = [`${run.escalated ? "escalated → " : ""}${run.profile}`, run.model];
  if (run.budgetUsedPct !== null) parts.push(`budget ${Math.round(run.budgetUsedPct)}%`);
  return parts.join(" · ");
}

/** The stop log under a run that is stopping or stopped. */
function pagerStopLog(run: Run, lost: boolean, stops: StopView): HTMLElement[] {
  const { steps, note } = stopDetail(run, lost, stops);
  const out: HTMLElement[] = [];
  if (note !== null) {
    const line = stopNote(note, stops.error(run) !== null);
    line.setAttribute("data-part", "stop-note");
    out.push(line);
  }
  if (steps.length > 0) {
    const log = logView(steps);
    log.setAttribute("data-part", "stop-log");
    out.push(css(log, { "font-size": "11.5px" }));
  }
  return out;
}

/**
 * A running run, expanded: state, issue, elapsed and cost; the title; profile,
 * model and budget use; PR and Log links and Hold to stop (44px), then the stop
 * log while it stops.
 */
function pagerRunningRow(s: Snapshot, run: Run, feed: FeedState, now: number, stops: StopView): HTMLElement {
  const lost = feed.state === "lost";
  const asOf = lost && feed.lastFreshAt !== null ? feed.lastFreshAt : now;
  const glyph = statusGlyph(run.state, lost ? "running?" : run.state);
  if (lost) css(glyph, { opacity: ".6" });
  const figures = stale(
    css(el("span", { attrs: { "data-part": "figures" } }, `${duration(elapsedMinutes(run, asOf))} · ${run.costUsd === null ? "·" : usd(run.costUsd)}`), {
      ...MONO,
      color: "var(--text-2)",
      "margin-left": "auto",
      "white-space": "nowrap",
    }),
    lost,
  );
  const top = css(el("div", {}, glyph, issueToken(run.issue, run.state, run.repo), figures), { display: "flex", "align-items": "center", gap: "8px" });
  const title = css(el("span", {}, run.issue.title), { "font-size": "14px", ...WRAP });
  const meta = css(el("span", { class: "oc-alarm__meta", attrs: { "data-part": "profile" } }, pagerProfileLine(run)), WRAP);

  const actions = css(el("div", {}), { display: "flex", "align-items": "center", gap: "10px", "flex-wrap": "wrap" });
  const links = [run.prUrl ? textLink("PR", run.prUrl) : textLink("Issue", run.issue.url), textLink("Log", run.logUrl, { log: true })];
  for (const a of links) if (a) append(actions, css(a, MONO));
  if (s.factory.stopAvailable) {
    const button = stops.control(run);
    append(actions, css(button, { "margin-left": "auto", height: "44px", "min-height": "44px", "border-radius": "22px" }));
  }

  const row = css(el("div", { attrs: { "data-run": run.id, "data-state": run.state } }, top, title, meta, actions, ...pagerStopLog(run, lost, stops)), {
    padding: "12px",
    display: "flex",
    "flex-direction": "column",
    gap: "10px",
    "border-bottom": "1px solid var(--seam)",
  });
  return row;
}

/** Any other run, on one line: state, issue, title, cost (or who stopped it and when). */
function pagerRow(run: Run, lost: boolean, stops: StopView): HTMLElement {
  const title = css(el("span", { attrs: { title: run.issue.title } }, run.issue.title), {
    "font-size": "13px",
    color: "var(--text-2)",
    flex: "1",
    "min-width": "0",
    "white-space": "nowrap",
    overflow: "hidden",
    "text-overflow": "ellipsis",
  });
  const stoppedBy = run.state === "stopped" && run.stoppedBy !== null;
  const right = stoppedBy
    ? css(mono(`@${run.stoppedBy}${run.stoppedAt === null ? "" : ` ${clock(run.stoppedAt)}`}`, "var(--text-3)"), { "font-size": "11px" })
    : mono(run.costUsd === null ? "·" : usd(run.costUsd));
  right.setAttribute("data-part", stoppedBy ? "stopped-by" : "cost");
  css(right, { "white-space": "nowrap" });
  const line = css(el("div", {}, statusGlyph(run.state), issueToken(run.issue, run.state, run.repo), title, right), {
    display: "flex",
    "align-items": "center",
    gap: "8px",
    "min-height": "20px",
  });
  return css(el("div", { attrs: { "data-run": run.id, "data-state": run.state } }, line, ...pagerStopLog(run, lost, stops)), {
    padding: "12px",
    display: "flex",
    "flex-direction": "column",
    gap: "10px",
    "border-bottom": "1px solid var(--seam)",
  });
}

/** "6 more today" past the cutoff, as on desktop. */
function moreRuns(s: Snapshot, hidden: Run[]): HTMLElement | null {
  if (hidden.length === 0) return null;
  const start = dayStart(s.factory.spend.resetsAt);
  const today = hidden.every((r) => Date.parse(r.startedAt) >= start);
  const more = textLink(`${hidden.length} more ${today ? "today" : "in the last 24 h"}`, RUNS_URL);
  return more ? css(more, { ...MONO, "align-self": "flex-start" }) : null;
}

function pagerRuns(s: Snapshot, feed: FeedState, now: number, stops: StopView): HTMLElement {
  const lost = feed.state === "lost";
  const runs = runsView(s.runs);
  const running = runs.filter((r) => r.state === "running").length;
  const cap = lost ? "LAST KNOWN" : `LAST 24 H · ${running} RUNNING`;
  const head = pagerHead("oc-runs-h-pager", "Runs", el("span", { class: "oc-cap", attrs: { "data-part": "runs-cap" } }, cap));

  const shown = runs.slice(0, RUN_ROWS);
  const panel = css(el("div", { class: "oc-panel" }), { display: "flex", "flex-direction": "column" });
  for (const run of shown) append(panel, run.state === "running" ? pagerRunningRow(s, run, feed, now, stops) : pagerRow(run, lost, stops));
  if (shown.length === 0) {
    append(panel, css(el("div", { class: "oc-alarm__meta" }, "No runs in the last 24 hours."), { padding: "12px" }));
  }
  return pagerSection("oc-runs-h-pager", "runs", "4px 16px 16px", head, degraded(panel, lost), moreRuns(s, runs.slice(RUN_ROWS)));
}

/**
 * The pager, below 760px wide (`pager.dc.html`, `pager-states.dc.html`): one
 * scrolling column with the header, then Waiting on you, Runs and the spend
 * strip stacked. Its own layout, from the same view model as the control room.
 */
export function renderPager(s: Snapshot | null, feed: FeedState, now: number, stops: StopView = feedStops): HTMLElement {
  const root = page(header(s, feed, "pager"), pagerNotice(s, feed));
  root.setAttribute("data-layout", "pager");
  css(root, { width: "100%", "max-width": "100%", "overflow-x": "hidden" });
  if (s === null) {
    append(root, css(waitingForFeed(feed), { padding: "24px 16px" }));
    return root;
  }
  const lost = feed.state === "lost";
  const strip = degraded(spendStrip(spendView(s.factory, now)), lost);
  const subscription = degraded(subscriptionBlock(subscriptionView(s.factory, now)), lost);
  const shares = useBySource(shareView(s.factory));
  append(
    root,
    nowSection(s, feed, now, "pager"),
    pagerWaiting(s, feed, now),
    nextSection(s, feed, "pager"),
    pagerRuns(s, feed, now, stops),
    pagerSection("oc-spend-h-pager", "spend", "4px 16px 24px", pagerHead("oc-spend-h-pager", "Spend today"), strip, subscription, shares && degraded(shares, lost)),
  );
  return root;
}

// ---- Hover card ------------------------------------------------------------

/**
 * Opens an issue token's hover card on hover and on keyboard focus, and closes
 * it on leave, blur or Escape. The CSS does the same on devices with hover;
 * this makes keyboard focus work everywhere and lets Escape dismiss it.
 */
export function wireHoverCards(root: HTMLElement): void {
  for (const wrap of root.querySelectorAll<HTMLElement>(".oc-tokenwrap")) {
    const card = wrap.querySelector<HTMLElement>(".oc-hover");
    if (!card) continue;
    const doc = wrap.ownerDocument;
    const open = () => {
      // Open the card on the body, fixed to the window, so neither the runs
      // panel's sideways scroll nor a filter on a degraded panel (which would
      // become the fixed box's reference) clips or offsets it.
      const r = wrap.getBoundingClientRect();
      card.style.position = "fixed";
      card.style.top = `${r.bottom + 8}px`;
      if (card.dataset.edge === "right") {
        // Right-half chart bars: line the card's right edge up with the bar's, so it stays in the window.
        card.style.left = "auto";
        card.style.right = `${Math.max(0, doc.documentElement.clientWidth - r.right)}px`;
      } else {
        card.style.left = `${r.left}px`;
      }
      doc.body.appendChild(card);
      card.classList.add("oc-hover--open");
      doc.addEventListener("scroll", close, { capture: true, once: true });
    };
    const close = () => {
      card.classList.remove("oc-hover--open");
      if (card.dataset.edge === "right") {
        card.style.left = "auto";
        card.style.right = "0";
      }
      doc.removeEventListener("scroll", close, { capture: true });
      if (card.parentElement !== wrap) wrap.appendChild(card);
    };
    wrap.addEventListener("mouseenter", open);
    wrap.addEventListener("mouseleave", () => {
      if (!wrap.contains(document.activeElement)) close();
    });
    wrap.addEventListener("focusin", open);
    wrap.addEventListener("focusout", (event) => {
      const next = (event as FocusEvent).relatedTarget;
      if (!(next instanceof Node) || !wrap.contains(next)) close();
    });
    wrap.addEventListener("keydown", (event) => {
      if ((event as KeyboardEvent).key === "Escape") close();
    });
  }
}

// ---- The shell -------------------------------------------------------------

type MediaQuery = { matches: boolean; addEventListener?(type: "change", listener: () => void): void };

export type AppOptions = {
  root: HTMLElement;
  fetch?: Fetch;
  /** The clock; tests pass a fake one. */
  now?: () => number;
  matchMedia?: (query: string) => MediaQuery;
};

export type App = {
  /** Fetches the three routes now and renders. */
  refresh(): Promise<void>;
  /** Checks the feed state and renders what changed. */
  tick(): void;
  stop(): void;
  layout(): Layout;
};

/** Which focusable element had focus, by position, so a re-render can put it back. */
const FOCUSABLE = "a[href], button, [tabindex]";

export function startApp(options: AppOptions): App {
  const { root } = options;
  const now = options.now ?? (() => Date.now());
  const fetchFn = options.fetch;
  const matchMedia = options.matchMedia ?? ((q: string) => window.matchMedia(q));
  const media = matchMedia(PAGER_QUERY);
  const wideMedia = matchMedia(WIDE_QUERY);

  const startedAt = now();
  let snapshot: Snapshot | null = null;
  let lastSuccessAt: number | null = null;
  let renderedKey = "";
  let stopped = false;
  let refreshTimer: ReturnType<typeof setTimeout> | undefined;
  /** Bumped on every successful fetch whose body differs from the last. */
  let dataVersion = 0;
  let lastBody = "";
  /** Bumped when a stop's poll hands the page newer runs than a refresh in flight may carry. */
  let adoptions = 0;
  let version: VersionInfo | null = null;

  const layout = (): Layout => (media.matches ? "pager" : "desktop");
  const columns = (): Columns => (wideMedia.matches ? "three" : "two");

  const stops = createStopController({
    root,
    fetch: fetchFn,
    find: (repo, issue) => snapshot?.runs.runs.find((r) => r.repo === repo && r.issue.number === issue),
    available: () => snapshot?.factory.stopAvailable === true,
    adopt(runs) {
      if (snapshot === null) return;
      snapshot = { ...snapshot, runs };
      adoptions++;
      lastBody = JSON.stringify([snapshot.waiting, runs, snapshot.factory]);
      dataVersion++;
      render();
    },
    changed: () => render(true),
  });

  const feed = (): FeedState =>
    feedState({
      now: now(),
      startedAt,
      lastSuccessAt,
      generatedAt: snapshot ? [snapshot.waiting.generatedAt, snapshot.runs.generatedAt, snapshot.factory.generatedAt] : [],
    });

  /**
   * Renders when the data, the layout, the feed state or the minute changes.
   * In between, only the "FEED LOST 00:14" clock moves, so the page keeps the
   * operator's focus and any open hover card.
   */
  function render(force = false): void {
    const t = now();
    const f = feed();
    const key = JSON.stringify([layout(), columns(), f.state, Math.floor(t / MINUTE), dataVersion, version]);
    if (!force && key === renderedKey) {
      if (f.state === "lost") {
        const chip = root.querySelector(".oc-header .oc-feed");
        if (chip) {
          const hadFocus = document.activeElement === chip;
          const next = feedStatus(f, { clock: true });
          chip.replaceWith(next);
          if (hadFocus) next.focus();
        }
      }
      return;
    }
    // A hold under way keeps its buttons: the page draws again when it ends.
    if (stops.holding()) return;
    const focusables = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const focused = focusables.indexOf(document.activeElement as HTMLElement);

    const view = layout() === "pager" ? renderPager(snapshot, f, t, stops.view) : renderDesktop(snapshot, f, t, stops.view, columns());
    // The pager has no issue hover cards, but its API-equivalent captions open theirs the same way.
    wireHoverCards(view);
    root.replaceChildren(view, ...(version === null ? [] : [versionFooter(version)]));
    renderedKey = key;

    if (focused >= 0) root.querySelectorAll<HTMLElement>(FOCUSABLE)[focused]?.focus();
  }

  async function refresh(): Promise<void> {
    const adoptedBefore = adoptions;
    try {
      const [waiting, fetchedRuns, factory] = await Promise.all([getWaiting(fetchFn), getRuns(undefined, fetchFn), getFactory(fetchFn)]);
      if (stopped) return;
      // A stop's poll adopted newer runs while this refresh was in flight: don't put the older ones back.
      const runs = adoptions !== adoptedBefore && snapshot !== null ? snapshot.runs : fetchedRuns;
      lastSuccessAt = now();
      const body = JSON.stringify([waiting, runs, factory]);
      if (body !== lastBody) {
        lastBody = body;
        dataVersion++;
        snapshot = { waiting, runs, factory };
      }
      stops.reconcile();
    } catch {
      // Keep the last good snapshot. The feed state turns lost after 30 s.
    }
    if (!stopped) render();
  }

  function loop(): void {
    void refresh().finally(() => {
      if (!stopped) refreshTimer = setTimeout(loop, REFRESH_MS);
    });
  }

  const ticker = setInterval(() => {
    if (!stopped) render();
  }, TICK_MS);
  for (const m of [media, wideMedia]) {
    m.addEventListener?.("change", () => {
      if (!stopped) render(true);
    });
  }

  render(true);
  loop();
  void loadVersion(fetchFn ?? ((input, init) => fetch(input, init))).then((info) => {
    if (stopped || info === null) return;
    version = info;
    render();
  });

  return {
    refresh,
    tick: () => render(),
    stop() {
      stopped = true;
      stops.destroy();
      clearInterval(ticker);
      if (refreshTimer !== undefined) clearTimeout(refreshTimer);
    },
    layout,
  };
}

// The page loads this file as app.js into an empty #app (index.html). Tests
// import it without that element, so nothing starts on import there.
if (typeof document !== "undefined") {
  const root = document.getElementById("app");
  if (root) startApp({ root });
}
