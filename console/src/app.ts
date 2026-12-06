/// <reference lib="dom" />
/**
 * The console's app shell (W1-5): fetch the three read routes every 15
 * seconds, build W1-2's view model, and render the cockpit: the band, then three card stacks (three
 * columns from 1100px, two from 700px), or tabs below 700px wide (Phase 2, C-5).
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
import { createCheckController } from "./check.js";
import { createDeployController } from "./deploy.js";
import { deployInScope, deployPanel, feedDeployUi, type DeployUi } from "./deploy-panel.js";
import { chipFor, scopeChips } from "./scope.js";
import { HISTORY_PAGE, checkPanels, cockpit, loadScope, saveScope, type StorageLike } from "./cockpit.js";
import { startHistory } from "./history.js";
import { createQueueController, feedQueues, type QueueView } from "./controls.js";
import {
  alarmCard,
  apiEquivalentCap,
  bulletBar,
  feedStatus,
  issueRef,
  key,
  issueLink,
  issueLinkWithHover,
  logView,
  pauseBlock,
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
import { append, bootReady, el, svg, type Child } from "./dom.js";
import { limitUsd, spendGauge, spendStrip } from "./gauge.js";
import { stacks, type StackTab } from "./stacks.js";
import { createStopController, feedStops, type StopView } from "./stop.js";
import {
  costView,
  crossSourceNote,
  dayStart,
  duration,
  feedState,
  nextGroups,
  nextView,
  type NextEntry,
  nowView,
  panelFactory,
  idleLine,
  pauseText,
  queueAction,
  queuePanels,
  runsView,
  shareView,
  sourceFeed,
  spendView,
  subscriptionView,
  clock,
  waitingView,
  type FeedState,
  type NextGroup,
  type QueuePanel,
} from "./view.js";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;

/** How often the shell fetches the three read routes. */
export const REFRESH_MS = 15 * SECOND;
/** How often the shell checks the feed state and ticks the "FEED LOST" clock. */
export const TICK_MS = SECOND;
/** Below this width the stacks become tabs (the phone layout). */
export const PAGER_QUERY = "(max-width: 699.98px)";
/** From this width the stacks are three columns; between the pager and this they are two (Waiting beside Running over Recent). */
export const WIDE_QUERY = "(min-width: 1100px)";
/** The runs table shows this many rows; the rest link out as "N more today". */
export const RUN_ROWS = 10;
/** A single-source feed's Next shows this many queued issues; the rest link out as "N more". */
export const NEXT_ROWS = 8;
/** On a combined feed, Next shows this many per source, then "N more". */
export const NEXT_PER_SOURCE = 5;
/**
 * Where "All runs" and "N more today" go: the operator's pull requests on
 * GitHub, newest first. The route contract has no URL for run history yet.
 */
export const RUNS_URL = "https://github.com/pulls?q=is%3Apr+involves%3A%40me+sort%3Acreated-desc";

export type Snapshot = { waiting: Waiting; runs: Runs; factory: Factory };

export type Layout = "desktop" | "pager";
/** The stack columns: three at 1100px and up, two (tablet widths) below that. */
export type Columns = "three" | "two";

/** The page's side padding on the desktop, in px. */
export const SHELL = { pad: 28 } as const;

/** Which layout a viewport `width` px wide gets: tabs ("pager") under 700px, two columns under 1100px, else three. */
export function columnsAt(width: number): Columns | "pager" {
  return width < 700 ? "pager" : width >= 1100 ? "three" : "two";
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

/** Sentence-case label text in the text face, not the engraved capitals of `oc-cap` (#169). */
const LABEL = { "text-transform": "none", "letter-spacing": "0", "font-family": "var(--font-sans)", "font-size": "12px" };

/** A section's quiet label, such as "Last 24 hours, newest first". */
function sectionLabel(text: string, attrs: Record<string, string> = {}): HTMLElement {
  return css(el("span", { class: "oc-cap", attrs }, text), LABEL);
}

/** Puts a column header made with `oc-cap` into sentence case. */
function sentenceCase<T extends HTMLElement>(node: T): T {
  for (const cap of [node, ...node.querySelectorAll<HTMLElement>(".oc-cap")]) if (cap.classList.contains("oc-cap")) css(cap, LABEL);
  return node;
}

// ---- Rows (#169) -----------------------------------------------------------
// Every queue and run row is: the title at body size, then one muted line under
// it holding the identifier and the meta. No outlines, no chips, one height.

const ROW = { "box-sizing": "border-box", "min-height": "56px", padding: "8px 14px" };
/** Clips one line to its box with an ellipsis. */
const CLIP = { "white-space": "nowrap", overflow: "hidden", "text-overflow": "ellipsis", "min-width": "0" };
const WRAP = { "overflow-wrap": "anywhere", "min-width": "0" };

/** A row's title: body size, in the text face. Clipped on desktop, wrapped on the pager. */
function rowTitle(text: string, color: string, wrap = false): HTMLElement {
  const title = el("span", { attrs: { title: text, "data-part": "title" } }, text);
  return css(title, { "font-size": "14px", "line-height": "1.3", color, display: "block", ...(wrap ? WRAP : CLIP) });
}

/**
 * The muted line under a title: the row's one identifier first, then the meta,
 * each part set off by a dot. Text-2 on the panel meets AA (contrast.test.ts).
 * Parts clip with an ellipsis on desktop, wrap on the pager.
 */
function metaLine(identifier: Child, parts: Array<HTMLElement | null>, wrap = false): HTMLElement {
  const line = el("div", { attrs: { "data-part": "meta" } });
  css(line, {
    display: "flex",
    "align-items": "baseline",
    gap: wrap ? "2px 6px" : "6px",
    "flex-wrap": wrap ? "wrap" : "nowrap",
    "font-size": "12px",
    "line-height": "1.4",
    color: "var(--text-2)",
    "min-width": "0",
  });
  append(line, css(el("span", {}, identifier), { flex: "none", "max-width": "100%" }));
  for (const part of parts) {
    if (part === null) continue;
    css(part, wrap ? WRAP : { ...CLIP, flex: "0 1 auto" });
    append(line, el("span", { attrs: { "aria-hidden": "true" } }, "·"), part);
  }
  return line;
}

/** A part of a meta line, with a `data-part` so it can be found. */
const metaPart = (part: string, text: string) => el("span", { attrs: { "data-part": part } }, text);

/** The source a run came from, on a combined feed; null on a single-source one. */
const sourcePart = (run: Run): HTMLElement | null => (run.source === undefined ? null : metaPart("source", run.source));

/** Title over meta, filling the row. */
function rowBody(title: HTMLElement, meta: HTMLElement): HTMLElement {
  return css(el("div", { attrs: { "data-part": "body" } }, title, meta), { display: "flex", "flex-direction": "column", gap: "2px", flex: "1", "min-width": "0" });
}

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

function header(s: Snapshot | null, feed: FeedState, layout: Layout, queues: QueueView, check: HTMLElement | null = null): HTMLElement {
  const lost = feed.state === "lost";
  const pager = layout === "pager";
  const name = css(el("span", {}, "Operator console"), {
    "font-size": pager ? "17px" : "20px",
    "font-weight": "600",
    "letter-spacing": pager ? "-.3px" : "-.4px",
  });
  const right = css(el("div", {}), { "margin-left": "auto", display: "flex", "align-items": "center", gap: pager ? "8px 10px" : "14px", ...(pager ? { "flex-wrap": "wrap", "justify-content": "flex-end" } : {}) });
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
    const left = crossSourceNote(s.factory);
    if (left !== null) append(right, css(el("span", { attrs: { "data-part": "cross-note" } }, left), { ...MONO, color: "var(--blocked)" }));
  }
  append(right, el("a", { class: "oc-key oc-key--out oc-key--chip", attrs: { href: HISTORY_PAGE, "data-part": "history-nav" } }, "History"));
  append(right, feedStatus(feed, { clock: true }));
  append(right, queues.refresh(), check);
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
      ? css(sectionLabel(view.cards.some((c) => "position" in c && c.position !== undefined) ? "In priority order" : "Oldest first in each kind"), { "margin-left": "auto" })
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

/** The runs grid's fixed column widths in px; the run column (title over meta) is flexible. */
export const RUN_COLUMNS = { state: 96, cost: 72, links: 84, stop: 128 } as const;
/** The title never gets less than this; the table scrolls sideways in a narrower column instead of squeezing it away. */
export const TITLE_MIN = 220;
const GRID_GAP = 12;
const GRID_PAD = 14;

/** The runs grid: state, the run (title over its meta line), cost, links, Stop. Every row is its own grid with the same columns. */
const RUN_GRID = `${RUN_COLUMNS.state}px minmax(${TITLE_MIN}px, 1fr) ${RUN_COLUMNS.cost}px ${RUN_COLUMNS.links}px ${RUN_COLUMNS.stop}px`;

function gridRow(cells: Child[], props: Record<string, string>): HTMLElement {
  const c = RUN_COLUMNS;
  const fixed = c.state + c.cost + c.links + c.stop + TITLE_MIN + 4 * GRID_GAP + 2 * GRID_PAD;
  return css(el("div", { attrs: { role: "row" } }, ...cells), {
    display: "grid",
    "grid-template-columns": RUN_GRID,
    "min-width": `${fixed}px`,
    "box-sizing": "border-box",
    gap: `${GRID_GAP}px`,
    "align-items": "center",
    padding: `0 ${GRID_PAD}px`,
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
function runRow(s: Snapshot, run: Run, feed: FeedState, now: number, stops: StopView): HTMLElement[] {
  const lost = feed.state === "lost";
  const running = run.state === "running";
  // While lost, a running run's elapsed time is only known up to the last fresh data.
  const asOf = lost && feed.lastFreshAt !== null ? feed.lastFreshAt : now;

  const glyph = statusGlyph(run.state, running && lost ? "running?" : run.state);

  const title = rowTitle(run.issue.title, running ? "var(--text-1)" : "var(--text-2)");
  title.setAttribute("tabindex", "0");
  title.classList.add("oc-runtitle");
  if (run.escalated) {
    append(title, " ", css(el("span", { attrs: { "data-part": "escalated" } }, "▲ escalated"), {
      color: "var(--blocked)",
      "font-family": "var(--font-mono)",
      "font-size": "11px",
    }));
  }

  const elapsed = stale(metaPart("elapsed", duration(elapsedMinutes(run, asOf))), running && lost);
  const profileText =
    run.state === "stopped" && run.stoppedBy !== null
      ? `@${run.stoppedBy}${run.stoppedAt === null ? "" : ` ${clock(run.stoppedAt)}`}`
      : `${shortProfile(run.profile)} · ${run.model}`;
  const meta = metaLine(issueLinkWithHover(runHover(run, asOf, waitReasons(s, run))), [sourcePart(run), elapsed, metaPart("profile", profileText)]);

  const cost = css(el("span", { attrs: { role: "cell", "data-part": "cost" } }, run.costUsd === null ? "·" : usd(run.costUsd)), {
    ...MONO,
    "text-align": "right",
    color: running ? "var(--text-1)" : "var(--text-2)",
  });
  if (running) stale(cost, lost);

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

  const row = gridRow([cell(glyph), cell(rowBody(title, meta)), cost, links, stop], {
    ...ROW,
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
  const cap = lost && feed.lastFreshAt !== null ? `Last known · ${clock(feed.lastFreshAt)}` : "Last 24 hours, newest first";
  const allRuns = textLink("All runs", RUNS_URL);
  if (allRuns) css(allRuns, { ...MONO, "margin-left": "auto" });
  const head = sectionHead("oc-runs-h", "Runs", sectionLabel(cap), allRuns);

  const panel = css(el("div", { class: "oc-panel", attrs: { role: "table", "aria-labelledby": "oc-runs-h" } }), {
    position: "relative",
    "overflow-x": "auto",
  });
  const caps = ["State", "Run", "API cost", "Links", ""].map((t, i) => {
    const c = css(sentenceCase(el("span", { class: "oc-cap", attrs: { role: "columnheader" } }, t === "API cost" ? apiEquivalentCap(t, { edge: "right" }) : t)), {
      "min-width": "0",
      overflow: "hidden",
      "white-space": "nowrap",
      "text-overflow": "ellipsis",
    });
    return i === 2 ? css(c, { "text-align": "right" }) : c;
  });
  const shown = runs.slice(0, RUN_ROWS);
  const hidden = runs.slice(RUN_ROWS);
  append(panel, gridRow(caps, { padding: "8px 14px" }));
  for (const run of shown) append(panel, ...runRow(s, run, feed, now, stops));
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

/** The line naming a stale source a cross-source figure leaves out, or null. */
function crossNote(s: Snapshot): HTMLElement | null {
  const note = crossSourceNote(s.factory);
  return note === null ? null : css(el("span", { class: "oc-alarm__meta", attrs: { "data-part": "cross-note" } }, note), { color: "var(--blocked)" });
}

/** The expanded spend view in the pager: the strip, the subscription and the shares. */
function pagerSpendDetail(full: Snapshot, feed: FeedState, now: number): HTMLElement {
  const lost = feed.state === "lost";
  return pagerSection("oc-spend-h-pager", "spend", "4px 0 12px", pagerHead("oc-spend-h-pager", "Spend today"), crossNote(full), degraded(spendStrip(spendView(full.factory, now)), lost), spendBySource(full, now), degraded(subscriptionBlock(subscriptionView(full.factory, now)), lost), ((shares) => shares && degraded(shares, lost))(useBySource(shareView(full.factory))));
}

/** One line per source on a combined feed: its spend today. Null on a single-source feed. */
function spendBySource(s: Snapshot, now: number): HTMLElement | null {
  const panels = s.factory.sources == null ? [] : queuePanels(s.factory);
  if (panels.length < 2) return null;
  const list = css(el("ul", { attrs: { "data-part": "spend-by-source", "aria-label": "Spend by source" } }), { margin: "0", padding: "0", "list-style": "none", display: "flex", "flex-direction": "column", gap: "4px" });
  for (const panel of panels) {
    const v = spendView(panelFactory(s.factory, panel), now);
    append(list, css(el("li", { attrs: { "data-source": panel.source ?? "" } }, mono(`${panel.source ?? "Queue"}  ${usd(v.todayUsd)} of ${limitUsd(v.limitUsd)}`)), { display: "block" }));
  }
  return list;
}

/** The expanded spend view the cockpit dial opens: the full gauge, spend by source, then cost by run today. */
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
  return section("oc-spend-h", "spend", sectionHead("oc-spend-h", "Spend today"), crossNote(s), gauge, spendBySource(s, now), subscription, shares && degraded(shares, lost), degraded(byRun, lost));
}

// ---- Sources: one panel each, with Pause and Resume (ADR-013) ----------------

/** The words for a source's queue right now: the feed's pause, or that it dispatches. */
function queueStatus(panel: QueuePanel, queues: QueueView): string {
  return queues.status(panel) ?? (panel.pause ? pauseText(panel.pause) : panel.spend.paused ? "paused for spend" : "dispatching");
}

/**
 * One source's panel: its name and host, its own feed status, then (on a
 * combined feed) its spend and slots, what its queue is doing, the pause it is
 * under and the one hold the feed offers. A stale source is struck and
 * desaturated alone; the other panels stay live. `full` is false on a
 * single-source feed, whose spend and slots are already on the page.
 */
function sourcePanel(s: Snapshot, panel: QueuePanel, feed: FeedState, now: number, layout: Layout, queues: QueueView, full: boolean): HTMLElement {
  const pagerLayout = layout === "pager";
  const own = sourceFeed(feed, panel, now);
  const lost = own.state === "lost";
  const name = panel.source ?? "Queue";

  const head = css(
    el(
      "div",
      { attrs: { "data-part": "source-panel-head" } },
      css(el("h3", { attrs: { "data-part": "source-name" } }, name), { margin: "0", "font-size": "14px", "font-weight": "600", color: "var(--text-1)" }),
      panel.host === null ? null : mono(panel.host, "var(--text-3)"),
      css(feedStatus(own, { clock: true }), { "margin-left": "auto" }),
    ),
    { display: "flex", "align-items": "center", gap: "8px", "flex-wrap": "wrap" },
  );

  const body: Child[] = [];
  if (full) {
    body.push(spendStrip(spendView(panelFactory(s.factory, panel), now)));
    const slots = css(mono(`slots ${panel.slots.used}/${panel.slots.cap} · ${panel.queued} queued`), { display: "block" });
    slots.setAttribute("data-part", "source-slots");
    body.push(slots);
  }
  const status = css(el("div", { attrs: { "data-part": "source-status" } }, queueStatus(panel, queues)), { "font-size": "13px", color: "var(--text-1)" });
  body.push(status);
  const idle = idleLine(panel);
  if (idle !== null) body.push(css(el("div", { class: "oc-alarm__meta", attrs: { "data-part": "source-idle" } }, idle), { "font-size": "13px" }));
  if (panel.pause) body.push(pauseBlock(panel.pause, { now: lost && own.lastFreshAt !== null ? own.lastFreshAt : now, density: "compact" }));

  const content = degraded(css(el("div", { attrs: { "data-part": "source-body" } }, ...body), { display: "flex", "flex-direction": "column", gap: "10px" }), lost);
  if (lost) status.setAttribute("title", "Last known: this source's feed is lost");

  const offered = queueAction(panel, lost);
  const control = queues.control(panel, lost);
  if (control !== null && pagerLayout) css(control, { height: "44px", "min-height": "44px", "border-radius": "22px" });
  const error = queues.error(panel);
  const notes: Child[] = [];
  if (error !== null) notes.push(stopNote(error, true));
  else if (offered.blocked !== null) notes.push(stopNote(offered.blocked, false));
  for (const note of notes) (note as HTMLElement).setAttribute("data-part", "queue-note");
  const check = queues.check.button(panel);
  const checkError = queues.check.error(panel);
  if (checkError !== null) {
    const note = stopNote(checkError, true);
    note.setAttribute("data-part", "check-note");
    notes.push(note);
  }
  const actions = control === null && check === null && notes.length === 0 ? null : css(el("div", { attrs: { "data-part": "source-actions" } }, control, check, ...notes), { display: "flex", "flex-direction": "column", "align-items": "flex-start", gap: "8px" });

  return css(el("article", { class: "oc-panel", attrs: { "data-part": "source-panel", "data-source": panel.source ?? "", "data-feed": own.state, "aria-label": name } }, head, content, actions), {
    padding: "14px",
    display: "flex",
    "flex-direction": "column",
    gap: "12px",
    "min-width": "0",
  });
}

/**
 * Sources: a panel per entry in `factory.sources`, each with its own spend,
 * slots, pause and feed-lost state. A single-source feed that offers Pause or
 * Resume has one panel, "Queue", with just the status and the hold. Null when
 * there is nothing to show.
 */
export function sourcesSection(s: Snapshot, feed: FeedState, now: number, layout: Layout, queues: QueueView = feedQueues): HTMLElement | null {
  const panels = queuePanels(s.factory);
  if (panels.length === 0) return null;
  const pagerLayout = layout === "pager";
  const combined = s.factory.sources !== null;
  const id = `oc-sources-h-${layout}`;
  const count = mono(String(panels.length), "var(--text-3)");
  count.setAttribute("data-part", "sources-count");
  const head = (pagerLayout ? pagerHead : sectionHead)(id, combined ? "Sources" : "Queue", combined ? count : null);
  const list = css(
    el("div", { attrs: { "data-part": "sources" } }, ...panels.map((p) => sourcePanel(s, p, feed, now, layout, queues, combined))),
    pagerLayout
      ? { display: "flex", "flex-direction": "column", gap: "12px" }
      : { display: "grid", "grid-template-columns": "repeat(auto-fit, minmax(240px, 1fr))", gap: "12px", "align-items": "start" },
  );
  return pagerLayout ? pagerSection(id, "sources", "4px 16px", head, list) : section(id, "sources", head, list);
}

// ---- Now and Next ----------------------------------------------------------

/**
 * One running run: state, then the title over one muted line with the issue,
 * profile, model, elapsed and cost so far. Read-only: Stop lives on the run's
 * row under Runs.
 */
function nowRow(s: Snapshot, run: Run, feed: FeedState, now: number, layout: Layout): HTMLElement {
  const lost = feed.state === "lost";
  const asOf = lost && feed.lastFreshAt !== null ? feed.lastFreshAt : now;
  const pagerLayout = layout === "pager";
  const glyph = statusGlyph(run.state, lost ? "running?" : run.state);
  const identifier = pagerLayout ? issueLink(run.issue, run.repo) : issueLinkWithHover(runHover(run, asOf, waitReasons(s, run)));
  const title = rowTitle(run.issue.title, "var(--text-1)", pagerLayout);
  const meta = metaLine(
    identifier,
    [
      sourcePart(run),
      metaPart("profile", `${shortProfile(run.profile)} · ${run.model}`),
      stale(metaPart("elapsed", duration(elapsedMinutes(run, asOf))), lost),
      stale(metaPart("cost", run.costUsd === null ? "·" : usd(run.costUsd)), lost),
    ],
    pagerLayout,
  );
  return css(el("div", { attrs: { "data-now": run.id, "data-state": run.state } }, glyph, rowBody(title, meta)), {
    ...ROW,
    display: "flex",
    "align-items": "center",
    gap: "12px",
    background: "rgba(61,139,255,.06)",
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

/** One queued issue: the title over one muted line with the issue and its first reason in words. */
function nextRow(entry: NextEntry, layout: Layout): HTMLElement {
  const pagerLayout = layout === "pager";
  const { item } = entry;
  const title = rowTitle(item.issue.title, "var(--text-1)", pagerLayout);
  const reasonLine = entry.reason === null ? null : `${entry.reason}${entry.more > 0 ? ` · +${entry.more} more` : ""}`;
  const reason = reasonLine ? metaPart("reason", reasonLine) : null;
  if (reason) reason.setAttribute("title", item.reasons.map((r) => r.detail).join("; "));
  const identifier = pagerLayout ? issueLink(item.issue, item.repo) : issueLinkWithHover(queuedHover(item));
  const meta = metaLine(identifier, [reason], pagerLayout);
  return css(el("div", { attrs: { "data-queued": `${item.repo}#${item.issue.number}` } }, rowBody(title, meta)), {
    ...ROW,
    display: "flex",
    "align-items": "center",
    gap: "12px",
  });
}

/** A source's header row on a combined feed: "factory · 4". */
function sourceHead(group: NextGroup): HTMLElement {
  return css(
    el("div", { attrs: { "data-part": "source-head", "data-source": group.source ?? "", role: "heading", "aria-level": "3" } }, css(el("span", {}, group.source ?? ""), { color: "var(--text-1)", "font-weight": "500" }), ` · ${group.total}`),
    { padding: "12px 14px 0", "font-size": "12px", color: "var(--text-2)" },
  );
}

/** Next: `factory.queue` in order, each with its first reason; on a combined feed, grouped by source. */
export function nextSection(s: Snapshot, feed: FeedState, layout: Layout): HTMLElement {
  const lost = feed.state === "lost";
  const pagerLayout = layout === "pager";
  const entries = nextView(s.runs, s.waiting, s.factory);
  const id = `oc-next-h-${layout}`;
  const count = mono(String(entries.length), "var(--text-3)");
  count.setAttribute("data-part", "next-count");
  const head = (pagerLayout ? pagerHead : sectionHead)(id, "Next", count);

  const panel = css(el("div", { class: "oc-panel", attrs: { "data-part": "next" } }), { display: "flex", "flex-direction": "column" });
  const more = (hidden: number) => {
    const link = hidden > 0 ? textLink(`${hidden} more`, QUEUE_URL) : null;
    return link ? css(link, { ...MONO, "align-self": "flex-start", margin: "0 14px 10px" }) : null;
  };
  for (const group of nextGroups(entries, NEXT_PER_SOURCE, NEXT_ROWS)) {
    if (group.source !== null) append(panel, sourceHead(group));
    for (const entry of group.shown) append(panel, nextRow(entry, layout));
    append(panel, more(group.hidden));
  }
  if (entries.length === 0) {
    append(panel, css(el("span", { class: "oc-alarm__meta", attrs: { "data-part": "next-empty" } }, "Nothing queued."), { padding: "12px 14px" }));
  }
  const body = degraded(panel, lost);
  return pagerLayout ? pagerSection(id, "next", "4px 16px", head, body) : section(id, "next", head, body);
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

/** The chip row and the band under the header, as one block that dims with a lost feed. */
function cockpitBlock(band: ReturnType<typeof cockpit>, feed: FeedState, layout: Layout): HTMLElement {
  const pager = layout === "pager";
  degraded(band.band, feed.state === "lost");
  return css(el("div", { attrs: { "data-part": "cockpit-block" } }, band.nav, band.band), {
    display: "flex",
    "flex-direction": "column",
    gap: pager ? "12px" : "16px",
    padding: pager ? "12px 16px 4px" : `20px ${SHELL.pad}px 0`,
  });
}

/**
 * The cockpit from 700px up: header, banner row, the chips and band, then the
 * stacks (Waiting on you, Running, Recent), the sources and the spend detail.
 * The stylesheet sets the columns: three from 1100px, two below that.
 */
export function renderDesktop(
  s: Snapshot | null,
  feed: FeedState,
  now: number,
  stops: StopView = feedStops,
  columns: Columns = "three",
  queues: QueueView = feedQueues,
  scope: string | null = null,
  deploy: DeployUi = feedDeployUi,
  spendOpen = false,
  queueOpen = false,
): HTMLElement {
  const band = s === null ? null : cockpit(s, scope, now, { wide: columns === "three", detail: spendOpen ? spendSection(s, feed, now) : null, queueOpen });
  const check = s === null || band === null ? null : queues.check.scope(checkPanels(band.chip, s));
  const root = page(header(s, feed, "desktop", queues, check), bannerRow(s, feed, "desktop"));
  root.setAttribute("data-layout", "desktop");
  root.setAttribute("data-columns", columns);
  if (s === null || band === null) {
    append(root, waitingForFeed(feed));
    return root;
  }
  append(root, cockpitBlock(band, feed, "desktop"));
  append(root, floor(s, band, feed, now, stops, queues, "desktop", false, "waiting", deploy));
  append(root, band.sheet);
  return root;
}

/**
 * Everything under the band: the three card stacks (three columns from 1100px,
 * two below that, tabs under 700px), then the sources. Cards follow the chosen
 * chip; spend and the sources are the factory's.
 */
function floor(
  full: Snapshot,
  band: ReturnType<typeof cockpit>,
  feed: FeedState,
  now: number,
  stops: StopView,
  queues: QueueView,
  layout: Layout,
  tabs: boolean,
  tab: StackTab,
  deploy: DeployUi,
): HTMLElement {
  const pad = layout === "pager" ? "12px 16px 24px" : `20px ${SHELL.pad}px`;
  const body = stacks({ view: band.view, now, stops, scope: { key: band.chip.key, all: band.chip.repos === null }, tabs, tab, lost: feed.state === "lost", asOf: feed.state === "lost" ? feed.lastFreshAt : null, detail: (run) => pagerStopLog(run, feed.state === "lost", stops) });
  const seen = [...full.waiting.items, ...full.runs.runs, ...full.factory.queue];
  const scopedDeploy = full.factory.deploy === undefined ? undefined : deployInScope(full.factory.deploy, band.chip, seen);
  const panel = deployPanel(scopedDeploy, { now, ui: deploy, lost: feed.state === "lost" });
  return css(el("div", { attrs: { "data-part": "floor" } }, body, panel && degraded(panel, feed.state === "lost"), sourcesSection(full, feed, now, layout, queues)), {
    flex: "1",
    padding: pad,
    display: "flex",
    "flex-direction": "column",
    gap: "20px",
    "min-width": "0",
  });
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
  if (run.state === "stopped" && run.stoppedBy !== null) {
    out.push(css(el("div", { attrs: { "data-part": "stopped-by" } }, `Stopped by @${run.stoppedBy}${run.stoppedAt === null ? "" : ` ${clock(run.stoppedAt)}`}`), { ...MONO, color: "var(--text-2)" }));
  }
  if (note !== null) {
    out.push(el("div", { attrs: { "data-part": "stop-note" } }, stopNote(note, stops.error(run) !== null)));
  }
  if (steps.length > 0) {
    const log = logView(steps);
    log.setAttribute("data-part", "stop-log");
    out.push(css(log, { "font-size": "11.5px" }));
  }
  return out;
}

/**
 * A running run, expanded: state and title, one muted line with the issue,
 * elapsed, cost, profile, model and budget use, then the PR and Log links and
 * Hold to stop (44px), then the stop log while it stops.
 */
function pagerRunningRow(s: Snapshot, run: Run, feed: FeedState, now: number, stops: StopView): HTMLElement {
  const lost = feed.state === "lost";
  const asOf = lost && feed.lastFreshAt !== null ? feed.lastFreshAt : now;
  const glyph = statusGlyph(run.state, lost ? "running?" : run.state);
  if (lost) css(glyph, { opacity: ".6" });
  const meta = metaLine(
    issueLink(run.issue, run.repo),
    [
      sourcePart(run),
      stale(metaPart("figures", `${duration(elapsedMinutes(run, asOf))} · ${run.costUsd === null ? "·" : usd(run.costUsd)}`), lost),
      metaPart("profile", pagerProfileLine(run)),
    ],
    true,
  );
  const top = css(el("div", {}, glyph, rowBody(rowTitle(run.issue.title, "var(--text-1)", true), meta)), { display: "flex", "align-items": "center", gap: "12px" });

  const actions = css(el("div", {}), { display: "flex", "align-items": "center", gap: "10px", "flex-wrap": "wrap" });
  const links = [run.prUrl ? textLink("PR", run.prUrl) : textLink("Issue", run.issue.url), textLink("Log", run.logUrl, { log: true })];
  for (const a of links) if (a) append(actions, css(a, MONO));
  if (s.factory.stopAvailable) {
    const button = stops.control(run);
    append(actions, css(button, { "margin-left": "auto", height: "44px", "min-height": "44px", "border-radius": "22px" }));
  }

  return css(el("div", { attrs: { "data-run": run.id, "data-state": run.state } }, top, actions, ...pagerStopLog(run, lost, stops)), {
    ...ROW,
    display: "flex",
    "flex-direction": "column",
    gap: "10px",
  });
}

/** Any other run: state and title, then one muted line with the issue and its cost (or who stopped it and when). */
function pagerRow(run: Run, lost: boolean, stops: StopView): HTMLElement {
  const stoppedBy = run.state === "stopped" && run.stoppedBy !== null;
  const last = metaPart(
    stoppedBy ? "stopped-by" : "cost",
    stoppedBy ? `@${run.stoppedBy}${run.stoppedAt === null ? "" : ` ${clock(run.stoppedAt)}`}` : run.costUsd === null ? "·" : usd(run.costUsd),
  );
  const meta = metaLine(issueLink(run.issue, run.repo), [sourcePart(run), last], true);
  const line = css(el("div", {}, statusGlyph(run.state), rowBody(rowTitle(run.issue.title, "var(--text-2)", true), meta)), {
    display: "flex",
    "align-items": "center",
    gap: "12px",
  });
  return css(el("div", { attrs: { "data-run": run.id, "data-state": run.state } }, line, ...pagerStopLog(run, lost, stops)), {
    ...ROW,
    display: "flex",
    "flex-direction": "column",
    gap: "10px",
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
  const cap = lost ? "Last known" : `Last 24 hours · ${running} running`;
  const head = pagerHead("oc-runs-h-pager", "Runs", sectionLabel(cap, { "data-part": "runs-cap" }));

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
export function renderPager(
  s: Snapshot | null,
  feed: FeedState,
  now: number,
  stops: StopView = feedStops,
  queues: QueueView = feedQueues,
  scope: string | null = null,
  tab: StackTab = "waiting",
  deploy: DeployUi = feedDeployUi,
  spendOpen = false,
  queueOpen = false,
): HTMLElement {
  const band = s === null ? null : cockpit(s, scope, now, { wide: false, detail: spendOpen ? pagerSpendDetail(s, feed, now) : null, queueOpen });
  const check = s === null || band === null ? null : queues.check.scope(checkPanels(band.chip, s));
  const root = page(header(s, feed, "pager", queues, check), pagerNotice(s, feed));
  root.setAttribute("data-layout", "pager");
  css(root, { width: "100%", "max-width": "100%", "overflow-x": "hidden" });
  if (s === null || band === null) {
    append(root, css(waitingForFeed(feed), { padding: "24px 16px" }));
    return root;
  }
  append(root, cockpitBlock(band, feed, "pager"));
  append(root, floor(s, band, feed, now, stops, queues, "pager", true, tab, deploy));
  append(root, band.sheet);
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

type MediaQuery = {
  matches: boolean;
  addEventListener?(type: "change", listener: () => void): void;
  removeEventListener?(type: "change", listener: () => void): void;
};

export type AppOptions = {
  root: HTMLElement;
  fetch?: Fetch;
  /** The clock; tests pass a fake one. */
  now?: () => number;
  matchMedia?: (query: string) => MediaQuery;
  /** Where the chosen scope chip is kept; by default the device's local storage. */
  storage?: () => StorageLike;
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

/**
 * A focusable element's identity: its tag, data-* attributes and href. Elements
 * can come and go before it (the header's Check now follows the scope), so a
 * position among all focusables would land on a neighbour.
 */
function focusIdentity(el: HTMLElement): string {
  const data = [...el.attributes]
    .filter((a) => a.name.startsWith("data-") || a.name === "href")
    // The header's Check now lists the sources in scope, which changes with the chip.
    .map((a) => (a.name === "data-check-sources" ? a.name : `${a.name}=${a.value}`))
    .sort();
  return `${el.tagName}|${data.join("|")}`;
}

/** The focused element as an identity and its place among elements sharing it. */
function focusMark(root: HTMLElement): { id: string; nth: number; index: number } | null {
  const active = document.activeElement as HTMLElement | null;
  const focusables = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const index = active ? focusables.indexOf(active) : -1;
  if (!active || index < 0) return null;
  const id = focusIdentity(active);
  return { id, nth: focusables.slice(0, index).filter((f) => focusIdentity(f) === id).length, index };
}

function restoreFocus(root: HTMLElement, mark: { id: string; nth: number; index: number }): void {
  const focusables = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)];
  const same = focusables.filter((f) => focusIdentity(f) === mark.id);
  (same[mark.nth] ?? same[same.length - 1] ?? focusables[mark.index])?.focus();
}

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
  /** The same for the factory, when a pause or resume poll reads it. */
  let factoryAdoptions = 0;
  let version: VersionInfo | null = null;
  /** A refresh is in flight: the header's Refresh waits. */
  let inFlight = false;
  /** The scope chip chosen on this device; one the feed no longer has reads as All. */
  let scope: string | null = loadScope(options.storage);
  /** The phone tab. Not remembered: every visit starts on Waiting. */
  let tab: StackTab = "waiting";
  /** The operator opened the Deploy panel that has collapsed because every row is current. */
  let deployOpen = false;
  /** The operator opened the full spend gauge from the cockpit dial. */
  let spendOpen = false;
  let queueOpen = false;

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

  const queues = createQueueController({
    root,
    fetch: fetchFn,
    find: (source) => (snapshot === null ? undefined : queuePanels(snapshot.factory).find((p) => p.source === source)),
    lost: () => feed().state === "lost",
    adopt: adoptFactory,
    changed: () => render(true),
  });

  const deploys = createDeployController({
    root,
    fetch: fetchFn,
    components: () => snapshot?.factory.deploy?.components ?? [],
    scoped() {
      if (snapshot === null || snapshot.factory.deploy === undefined) return [];
      const { waiting, runs, factory } = snapshot;
      const chip = chipFor(scopeChips(waiting, runs, factory), scope);
      return deployInScope(snapshot.factory.deploy, chip, [...waiting.items, ...runs.runs, ...factory.queue]).components;
    },
    available: () => snapshot?.factory.deploy?.available === true,
    lost: () => feed().state === "lost",
    adopt: adoptFactory,
    changed: () => render(true),
  });

  /** A poll read a newer factory than the page has: take it. */
  function adoptFactory(factory: Factory): void {
    if (snapshot === null) return;
    snapshot = { ...snapshot, factory };
    factoryAdoptions++;
    lastBody = JSON.stringify([snapshot.waiting, snapshot.runs, factory]);
    dataVersion++;
    checks.reconcile();
    deploys.reconcile();
    render();
  }

  const checks = createCheckController({
    root,
    fetch: fetchFn,
    find: (source) => (snapshot === null ? undefined : queuePanels(snapshot.factory).find((p) => p.source === source)),
    adopt: adoptFactory,
    changed: () => render(true),
  });

  /** What the renderers read: the queue controller's view, plus Check now and Refresh. */
  const views: QueueView = {
    ...queues.view,
    check: checks.view,
    refresh() {
      const button = key(inFlight ? "Refreshing…" : "Refresh", { disabled: inFlight });
      button.classList.add("oc-key--chip");
      button.setAttribute("data-part", "refresh");
      button.setAttribute("aria-label", inFlight ? "Refreshing the feeds" : "Refresh the feeds now");
      if (inFlight) button.setAttribute("aria-busy", "true");
      return button;
    },
  };

  const feed = (): FeedState =>
    feedState({
      now: now(),
      startedAt,
      lastSuccessAt,
      generatedAt: snapshot ? [snapshot.waiting.generatedAt, snapshot.runs.generatedAt, snapshot.factory.generatedAt] : [],
    });

  const deployUi = (): DeployUi => ({ view: deploys.view, open: deployOpen });

  /**
   * Renders when the data, the layout, the feed state or the minute changes.
   * In between, only the "FEED LOST 00:14" clock moves, so the page keeps the
   * operator's focus and any open hover card.
   */
  function render(force = false): void {
    const t = now();
    const f = feed();
    const key = JSON.stringify([layout(), columns(), f.state, Math.floor(t / MINUTE), dataVersion, version, inFlight, scope, tab, deployOpen, spendOpen, queueOpen]);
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
    if (stops.holding() || queues.holding() || deploys.holding()) return;
    const mark = focusMark(root);

    const view = layout() === "pager" ? renderPager(snapshot, f, t, stops.view, views, scope, tab, deployUi(), spendOpen, queueOpen) : renderDesktop(snapshot, f, t, stops.view, columns(), views, scope, deployUi(), spendOpen, queueOpen);
    // The pager has no issue hover cards (desktop only), but its API-equivalent captions open theirs the same way.
    wireHoverCards(view);
    root.replaceChildren(view, ...(version === null ? [] : [versionFooter(version)]));
    renderedKey = key;

    if (mark) restoreFocus(root, mark);
  }

  async function refresh(): Promise<void> {
    inFlight = true;
    const adoptedBefore = adoptions;
    const factoryBefore = factoryAdoptions;
    try {
      const [waiting, fetchedRuns, fetchedFactory] = await Promise.all([getWaiting(fetchFn), getRuns(undefined, fetchFn), getFactory(fetchFn)]);
      if (stopped) return;
      // A stop's poll adopted newer runs while this refresh was in flight: don't put the older ones back.
      const runs = adoptions !== adoptedBefore && snapshot !== null ? snapshot.runs : fetchedRuns;
      // Likewise a pause or resume poll's factory.
      const factory = factoryAdoptions !== factoryBefore && snapshot !== null ? snapshot.factory : fetchedFactory;
      lastSuccessAt = now();
      const body = JSON.stringify([waiting, runs, factory]);
      if (body !== lastBody) {
        lastBody = body;
        dataVersion++;
        snapshot = { waiting, runs, factory };
      }
      stops.reconcile();
      queues.reconcile();
      checks.reconcile();
      deploys.reconcile();
    } catch {
      // Keep the last good snapshot. The feed state turns lost after 30 s.
    }
    inFlight = false;
    if (!stopped) render();
  }

  function loop(): void {
    void refresh().finally(() => {
      if (!stopped) refreshTimer = setTimeout(loop, REFRESH_MS);
    });
  }

  /** The header's Refresh: reload the three feeds now and restart the 15 s timer. */
  function refreshNow(): void {
    if (stopped || inFlight) return;
    if (refreshTimer !== undefined) clearTimeout(refreshTimer);
    refreshTimer = undefined;
    inFlight = true;
    render(true);
    loop();
  }
  const onRefresh = (event: Event) => {
    const target = event.target;
    if (target instanceof Element && target.closest('button[data-part="refresh"]')) refreshNow();
  };
  root.addEventListener("click", onRefresh);

  /** A scope chip: filter the page to it, and remember it on this device. */
  const onScope = (event: Event) => {
    const target = event.target;
    const chip = target instanceof Element ? target.closest<HTMLElement>("button[data-scope]") : null;
    const chosen = chip?.getAttribute("data-scope");
    if (chosen === null || chosen === undefined || chosen === scope) return;
    scope = chosen;
    saveScope(chosen, options.storage);
    render(true);
  };
  root.addEventListener("click", onScope);

  /** A phone tab: show that stack. */
  const onTab = (event: Event) => {
    const target = event.target;
    const button = target instanceof Element ? target.closest<HTMLElement>("button[data-tab-select]") : null;
    const chosen = button?.getAttribute("data-tab-select");
    if (chosen !== "waiting" && chosen !== "running" && chosen !== "recent") return;
    if (chosen === tab) return;
    tab = chosen;
    render(true);
    root.querySelector<HTMLElement>(`button[data-tab-select="${chosen}"]`)?.focus();
  };
  root.addEventListener("click", onTab);

  /** The Deploy panel's Show and Hide, for a panel that has collapsed. */
  const onDeployToggle = (event: Event) => {
    const target = event.target;
    const button = target instanceof Element ? target.closest<HTMLElement>("button[data-deploy-toggle]") : null;
    if (!button) return;
    deployOpen = button.getAttribute("data-deploy-toggle") === "show";
    render(true);
    root.querySelector<HTMLElement>("button[data-deploy-toggle]")?.focus();
  };
  root.addEventListener("click", onDeployToggle);

  /** The cockpit dial: open or close the full spend gauge. Escape closes it and returns to the dial. */
  const setSpend = (open: boolean) => {
    spendOpen = open;
    render(true);
    // The dial on a wide page, the strip on a phone: the one that can take focus.
    for (const b of [...root.querySelectorAll<HTMLElement>("button[data-spend-toggle]")].reverse()) {
      b.focus();
      if (document.activeElement === b) break;
    }
  };
  const onSpendToggle = (event: Event) => {
    const target = event.target;
    const button = target instanceof Element ? target.closest<HTMLElement>("button[data-spend-toggle]") : null;
    if (button) setSpend(button.getAttribute("data-spend-toggle") === "show");
  };
  const onSpendKey = (event: KeyboardEvent) => {
    if (event.key === "Escape" && spendOpen) setSpend(false);
  };
  root.addEventListener("click", onSpendToggle);
  root.addEventListener("keydown", onSpendKey);

  /** The Queued count opens the queue; Close, Escape or a tap on the backdrop closes it and returns to the count. */
  const setQueue = (open: boolean) => {
    if (queueOpen === open) return;
    queueOpen = open;
    render(true);
    root.querySelector<HTMLElement>(open ? 'button[data-part="queue-close"]' : "button[data-queue-toggle]")?.focus();
  };
  const onQueueClick = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLElement>("button[data-queue-toggle]");
    if (button) setQueue(button.getAttribute("data-queue-toggle") === "show");
    else if (queueOpen && target.getAttribute("data-part") === "queue-backdrop") setQueue(false);
  };
  const onQueueKey = (event: KeyboardEvent) => {
    if (event.key === "Escape" && queueOpen) setQueue(false);
  };
  root.addEventListener("click", onQueueClick);
  root.addEventListener("keydown", onQueueKey);

  const ticker = setInterval(() => {
    if (!stopped) render();
  }, TICK_MS);
  const onMedia = () => {
    if (!stopped) render(true);
  };
  for (const m of [media, wideMedia]) m.addEventListener?.("change", onMedia);

  render(true);
  bootReady();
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
      queues.destroy();
      checks.destroy();
      deploys.destroy();
      root.removeEventListener("click", onDeployToggle);
      root.removeEventListener("click", onSpendToggle);
      root.removeEventListener("keydown", onSpendKey);
      root.removeEventListener("click", onQueueClick);
      root.removeEventListener("keydown", onQueueKey);
      root.removeEventListener("click", onRefresh);
      for (const m of [media, wideMedia]) m.removeEventListener?.("change", onMedia);
      root.removeEventListener("click", onScope);
      root.removeEventListener("click", onTab);
      clearInterval(ticker);
      if (refreshTimer !== undefined) clearTimeout(refreshTimer);
    },
    layout,
  };
}

// The cockpit loads this file as app.js into an empty #app (index.html); history.html
// marks its #app with data-page="history". Tests import it without that element, so
// nothing starts on import there.
if (typeof document !== "undefined") {
  const root = document.getElementById("app");
  if (root) {
    if (root.getAttribute("data-page") === "history") startHistory({ root });
    else startApp({ root });
  }
}
