/// <reference lib="dom" />
/**
 * The cockpit band (plan C-2, `console/design/screens/phase-2.md`): scope chips,
 * the work panel (three counts, one stacked bar, a thin bar per repo), the
 * compact spend dial, the last 24 hours and the link to History.
 *
 * The first half is the view model: pure functions from the snapshot to what the
 * band shows. The second half builds the DOM from it, with the CSS classes
 * `console/design/components.css` defines; nothing here sets a colour.
 *
 * Every Phase 2 field is optional. Without `projects` the chips are the feed's
 * repos, and without `last24h` the 24-hour panel is left out.
 */
import { age, repoLabel, usd } from "./components.js";
import { append, el, githubHref, OUT_ATTRS, svg, type Child } from "./dom.js";
import { ALL, chipFor, inScope, repoCounts, scopeChips, scoped, totalCounts, type RepoCounts, type ScopeChip } from "./scope.js";
import type { Factory, Run, Runs, Waiting } from "./api.js";
import { CAUTION_SHARE, duration, holdText, idleLine, nextGroups, nextView, queuePanels, spendView, type QueuePanel, type SpendView } from "./view.js";

const MINUTE = 60_000;

type Snapshot = { waiting: Waiting; runs: Runs; factory: Factory };

// ---- The chosen scope, kept on this device -----------------------------------

/** The local storage key for this device's scope chip. */
export const SCOPE_KEY = "oc.scope";

export type StorageLike = Pick<Storage, "getItem" | "setItem">;
const defaultStorage = (): StorageLike => window.localStorage;

/** The saved chip key, or null when nothing is saved or storage fails (private mode, blocked, absent). */
export function loadScope(storage: () => StorageLike = defaultStorage): string | null {
  try {
    return storage().getItem(SCOPE_KEY);
  } catch {
    return null;
  }
}

/** Saves the chip key; a storage failure only means the choice isn't remembered. */
export function saveScope(key: string, storage: () => StorageLike = defaultStorage): void {
  try {
    storage().setItem(SCOPE_KEY, key);
  } catch {
    // Not remembered: the next load shows All.
  }
}

// ---- History links ----------------------------------------------------------

/**
 * Where History lives, relative to the page so every feed's path works (ADR-012).
 * The page itself is C-6's; the query says what to show.
 */
export const HISTORY_PAGE = "history.html";

/** The History link for a scope, and a repo when one is chosen. "All" and no repo add nothing. */
export function historyHref(scope: string, repo: string | null = null): string {
  const query = new URLSearchParams();
  if (scope !== ALL) query.set("scope", scope);
  if (repo !== null) query.set("repo", repoLabel(repo));
  const text = query.toString();
  return text === "" ? HISTORY_PAGE : `${HISTORY_PAGE}?${text}`;
}

// ---- The view model ----------------------------------------------------------

/** One chip with its waiting count, which counts the whole feed, not just the chosen scope. */
export type ChipView = { key: string; label: string; waiting: number; selected: boolean };

/** The chips, the one selected, and each chip's waiting count. Under two chips there is nothing to scope. */
export function chipViews(s: Snapshot, key: string | null): { chips: ChipView[]; chip: ScopeChip } {
  const all = scopeChips(s.waiting, s.runs, s.factory);
  const chip = chipFor(all, key);
  const chips = all.map((c) => ({
    key: c.key,
    label: c.label,
    waiting: s.waiting.items.filter((i) => inScope(c, i.repo)).length,
    selected: c.key === chip.key,
  }));
  return { chips, chip };
}

export type WorkView = {
  waiting: number;
  running: number;
  queued: number;
  ready: number;
  held: number;
  /** Age of the oldest waiting item, "2h"; null with none. */
  oldest: string | null;
  /** Elapsed time of the longest run, "31m"; null with none running. */
  longest: string | null;
  repos: RepoCounts[];
  /** The busiest repo's total, which sets the one scale every repo bar shares. */
  scale: number;
  /** The factory's slots, whatever the scope. */
  slots: { used: number; cap: number };
};

const isRunning = (run: Run): boolean => run.state === "running";

/** Counts for the work panel from a snapshot already cut to the scope. */
export function workView(s: Snapshot, now: number): WorkView {
  const repos = repoCounts(s.waiting, s.runs, s.factory);
  const total = totalCounts(repos);
  const sinces = s.waiting.items.map((i) => Date.parse(i.since)).filter((t) => Number.isFinite(t));
  const starts = s.runs.runs.filter(isRunning).map((r) => Date.parse(r.startedAt)).filter((t) => Number.isFinite(t));
  return {
    ...total,
    oldest: sinces.length === 0 ? null : age(new Date(Math.min(...sinces)).toISOString(), now),
    longest: starts.length === 0 ? null : duration((now - Math.min(...starts)) / MINUTE),
    repos,
    scale: Math.max(1, ...repos.map((r) => r.waiting + r.running + r.queued)),
    slots: s.factory.slots,
  };
}

/** The aria-label for a repo's row: the counts in words, then what tapping does. */
export function repoLabelText(r: RepoCounts): string {
  return `${repoLabel(r.repo)}: ${r.waiting} waiting, ${r.running} running, ${r.queued} queued. Open history`;
}

/**
 * The sources a scope's Check now reaches: panels that offer `controls.check`
 * and, with a project chosen, hold something in it. A single-source feed has one
 * panel and no tags, so it always counts. A combined feed's source is read from
 * the items it tags; a project with none tagged has no sources to check.
 */
export function checkPanels(chip: ScopeChip, s: Snapshot): QueuePanel[] {
  return panelsInScope(chip, s, queuePanels(s.factory).filter((p) => p.controls.check === true));
}

/** The panels that hold something in the scope; with All, or on a single-source feed, every one. */
function panelsInScope(chip: ScopeChip, s: Snapshot, panels: QueuePanel[]): QueuePanel[] {
  if (chip.repos === null || s.factory.sources === null) return panels;
  const named = new Set<string>();
  for (const x of [...s.waiting.items, ...s.runs.runs, ...s.factory.queue]) if (x.source !== undefined && inScope(chip, x.repo)) named.add(x.source);
  return panels.filter((p) => p.source !== null && named.has(p.source));
}

/** The idle lines for the work panel: each idle source in scope, named when there are several. Dormant sources give none. */
export function idleLines(chip: ScopeChip, s: Snapshot): string[] {
  const panels = s.factory.sources === null ? [] : panelsInScope(chip, s, s.factory.sources.map((p) => ({ ...p })));
  const lines: string[] = [];
  for (const p of panels) {
    const line = idleLine(p);
    if (line !== null) lines.push(s.factory.sources !== null && s.factory.sources.length > 1 ? `${p.source}: ${line}` : line);
  }
  return lines;
}

/** The snapshot cut to the chosen chip, with the chips and the chip itself. */
export function scopeOf(s: Snapshot, key: string | null): { chip: ScopeChip; chips: ChipView[]; view: Snapshot } {
  const { chips, chip } = chipViews(s, key);
  return { chip, chips, view: scoped(chip, s.waiting, s.runs, s.factory) };
}

// ---- Scope chips --------------------------------------------------------------

/** The chip row, or null when the feed has one chip (a single repo has nothing to scope). */
export function scopeNav(chips: ChipView[]): HTMLElement | null {
  if (chips.length < 2) return null;
  const buttons = chips.map((c) => {
    const button = el(
      "button",
      { class: "oc-scope__chip", attrs: { type: "button", "aria-pressed": String(c.selected), "data-scope": c.key } },
      c.label,
      c.waiting > 0 ? el("span", { class: "oc-scope__n", attrs: { "aria-hidden": "true" } }, String(c.waiting)) : null,
    );
    if (c.waiting > 0) button.setAttribute("aria-label", `${c.label}, ${c.waiting} waiting on you`);
    return button;
  });
  return el("nav", { class: "oc-scope", attrs: { "aria-label": "Scope", "data-part": "scope-chips" } }, ...buttons);
}

// ---- Work ----------------------------------------------------------------------

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A segment whose width is its count, set through the CSSOM (the CSP blocks `style` attributes). */
function segment(cls: string, n: number): HTMLElement | null {
  if (n <= 0) return null;
  const node = el("span", { class: cls });
  node.style.setProperty("--n", String(n));
  return node;
}

/** The id of the queue panel the Queued count opens. */
export const QUEUE_PANEL_ID = "queue-panel";

function count(kind: "needs" | "running" | "queued", label: string, n: number, sub: string, open: boolean | null = null): HTMLElement {
  const attrs: Record<string, string> = { "data-part": `count-${kind}` };
  const kids = [el("span", { class: "oc-count__label" }, label), el("span", { class: "oc-count__n" }, String(n)), el("span", { class: "oc-count__sub" }, sub)];
  const cls = `oc-count oc-count--${kind}${n === 0 ? " oc-count--zero" : ""}`;
  // The queued count is a button when there is a queue to open.
  if (open === null) return el("div", { class: cls, attrs }, ...kids);
  Object.assign(attrs, { type: "button", "data-queue-toggle": open ? "hide" : "show", "aria-expanded": String(open), "aria-controls": QUEUE_PANEL_ID, "aria-haspopup": "dialog", "aria-label": `${n} queued. ${open ? "Hide" : "Show"} the queue` });
  const button = el("button", { class: cls, attrs }, ...kids);
  for (const [k, val] of Object.entries({ background: "none", border: "0", padding: "0", margin: "0", color: "inherit", cursor: "pointer", font: "inherit", "text-align": "left" })) button.style.setProperty(k, val);
  return button;
}

function repoRow(r: RepoCounts, scope: string): HTMLAnchorElement {
  const bar = el(
    "span",
    { class: "oc-repo-row__bar", attrs: { "aria-hidden": "true" } },
    segment("oc-fill--needs", r.waiting),
    segment("oc-fill--running", r.running),
    segment("oc-fill--queued", r.ready),
    segment("oc-fill--held", r.held),
  );
  const row = el(
    "a",
    { class: "oc-repo-row", attrs: { href: historyHref(scope, r.repo), "aria-label": repoLabelText(r), "data-part": "repo-row", "data-repo": repoLabel(r.repo) } },
    el("span", { class: "oc-repo-row__name" }, repoLabel(r.repo)),
    bar,
    el("span", { class: "oc-repo-row__n", attrs: { "aria-hidden": "true" } }, el("b", {}, String(r.waiting)), ` · ${r.running} · ${r.queued}`),
  );
  // The design's row is a button; a link needs its underline taken off.
  row.style.setProperty("text-decoration", "none");
  return row;
}

/** The work panel: counts, one stacked bar, a thin bar per repo. */
export function workPanel(w: WorkView, scope: string, options: { idle?: string[]; queueOpen?: boolean } = {}): HTMLElement {
  const queuedSub = w.queued === 0 ? "queue empty" : `${w.ready} ready · ${w.held} held`;
  const counts = el(
    "div",
    { class: "oc-counts" },
    count("needs", "Waiting on me", w.waiting, w.oldest === null ? "nothing waiting" : `oldest ${w.oldest}`),
    count("running", "Running", w.running, w.longest === null ? "nothing running" : `longest ${w.longest}`),
    count("queued", "Queued", w.queued, queuedSub, w.queued > 0 || options.queueOpen === true ? options.queueOpen === true : null),
  );
  const stack = el(
    "div",
    { class: "oc-stack", attrs: { role: "img", "aria-label": `${w.waiting} waiting on me, ${w.running} running, ${w.queued} queued`, "data-part": "work-bar" } },
    segment("oc-fill--needs", w.waiting),
    segment("oc-fill--running", w.running),
    segment("oc-fill--queued", w.ready),
    segment("oc-fill--held", w.held),
  );
  const head = el(
    "div",
    { class: "oc-sect" },
    el("span", { class: "oc-cap" }, "WORK"),
    el("span", { class: "oc-sect__end" }, `${plural(w.repos.length, "repo", "repos")} · slots ${w.slots.used}/${w.slots.cap}`),
  );
  const repos = w.repos.length === 0 ? null : el("div", { class: "oc-repos", attrs: { "data-part": "repos" } }, ...w.repos.map((r) => repoRow(r, scope)));
  repos?.style.setProperty("--unit", `${100 / w.scale}%`);
  const idle = (options.idle ?? []).map((line) => el("div", { class: "oc-alarm__meta", attrs: { "data-part": "idle-line" } }, line));
  return el("div", { class: "oc-panel oc-work", attrs: { "data-part": "work" } }, head, counts, stack, repos, ...idle);
}

/**
 * The queue: every queued issue with all its holds in plain words, grouped by
 * source on a combined feed. `s` is already cut to the scope. A dialog over a
 * backdrop; the page closes it on Escape, the Close button or a tap on the backdrop.
 */
export function queueSheet(s: Snapshot, chip: ScopeChip): HTMLElement {
  const entries = nextView(s.runs, s.waiting, s.factory);
  const title = chip.repos === null ? "Queue" : `Queue · ${chip.label}`;
  const close = el("button", { attrs: { type: "button", "data-queue-toggle": "hide", "aria-label": "Close the queue", "data-part": "queue-close" } }, "Close");
  const head = el("div", { class: "oc-sect" }, el("h2", { attrs: { id: `${QUEUE_PANEL_ID}-h` } }, title), el("span", { class: "oc-sect__end" }, String(entries.length)), close);
  const body = el("div", { attrs: { "data-part": "queue-list" } });
  for (const group of nextGroups(entries, Infinity, Infinity)) {
    const list = el("ul", { attrs: { "data-part": "queue-group", "data-source": group.source ?? "" } });
    if (group.source !== null) body.appendChild(el("h3", { attrs: { "data-part": "queue-source" } }, `${group.source} · ${group.total}`));
    for (const { item } of group.shown) {
      const holds = item.reasons.length === 0 ? ["no reason given"] : item.reasons.map(holdText);
      const label = `${repoLabel(item.repo)}#${item.issue.number}`;
      const href = githubHref(item.issue.url);
      const ref = href === null ? el("span", {}, label) : el("a", { attrs: { href, ...OUT_ATTRS } }, label);
      list.appendChild(
        el(
          "li",
          { attrs: { "data-queued": `${item.repo}#${item.issue.number}` } },
          ref,
          " ",
          el("span", {}, item.issue.title),
          el("div", { class: "oc-alarm__meta", attrs: { "data-part": "queue-holds" } }, holds.join(" · ")),
        ),
      );
    }
    body.appendChild(list);
  }
  if (entries.length === 0) body.appendChild(el("span", { class: "oc-alarm__meta", attrs: { "data-part": "queue-empty" } }, "Nothing queued."));
  const sheet = el("div", { class: "oc-panel", attrs: { id: QUEUE_PANEL_ID, role: "dialog", "aria-modal": "true", "aria-labelledby": `${QUEUE_PANEL_ID}-h`, "data-part": "queue-panel" } }, head, body);
  const backdrop = el("div", { attrs: { "data-part": "queue-backdrop" } }, sheet);
  const set = (n: HTMLElement, props: Record<string, string>) => {
    for (const [k, v] of Object.entries(props)) n.style.setProperty(k, v);
  };
  set(backdrop, { position: "fixed", inset: "0", background: "rgba(0,0,0,.5)", display: "flex", "align-items": "flex-start", "justify-content": "center", padding: "10vh 12px 12px", "z-index": "50", "overflow-y": "auto" });
  set(sheet, { width: "min(640px, 100%)", "max-height": "80vh", "overflow-y": "auto", padding: "14px", "box-sizing": "border-box" });
  set(body, { display: "flex", "flex-direction": "column", gap: "8px" });
  for (const ul of body.querySelectorAll<HTMLElement>("ul")) set(ul, { margin: "0", padding: "0", "list-style": "none", display: "flex", "flex-direction": "column", gap: "8px" });
  for (const h of body.querySelectorAll<HTMLElement>("h3")) set(h, { margin: "8px 0 0", "font-size": "12px", color: "var(--text-2)", "font-weight": "500" });
  set(head.querySelector<HTMLElement>("h2")!, { margin: "0", "font-size": "14px", "font-weight": "600" });
  set(close, { "margin-left": "auto", cursor: "pointer", "min-height": "32px" });
  return backdrop;
}

/** The id of the expanded spend view the dial controls. */
export const SPEND_DETAIL_ID = "spend-detail";

// ---- Spend ----------------------------------------------------------------------

const polar = (cx: number, cy: number, r: number, deg: number): [number, number] => [
  cx + r * Math.cos(((deg - 90) * Math.PI) / 180),
  cy + r * Math.sin(((deg - 90) * Math.PI) / 180),
];

const arc = (cx: number, cy: number, r: number, a0: number, a1: number): string => {
  const [x0, y0] = polar(cx, cy, r, a0);
  const [x1, y1] = polar(cx, cy, r, a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
};

const A0 = -120;
const A1 = 120;
/** The angle for a share of the limit: a 240° sweep, a little past the limit at most. */
const at = (share: number): number => A0 + (A1 - A0) * Math.min(Math.max(share, 0), 1.04);

const usdShort = (value: number): string => (Number.isInteger(value) ? `$${value}` : usd(value));

/** The compact dial: a 240° arc to today's spend, the near-limit band, the limit tick and the forecast marker. */
export function spendDial(v: SpendView): SVGElement {
  const cx = 100;
  const cy = 92;
  const r = 74;
  const share = v.limitUsd > 0 ? v.todayUsd / v.limitUsd : 0;
  const near = share >= CAUTION_SHARE || v.zone === "limit";
  const node = svg("svg", {
    viewBox: "0 0 200 150",
    role: "img",
    "aria-label": `Spend today ${usd(v.todayUsd)} of a ${usdShort(v.limitUsd)} limit${v.forecastUsd === null ? "" : `, forecast ${usdShort(Math.round(v.forecastUsd))} by midnight`}`,
    "data-part": "spend-dial",
  });
  const path = (cls: string, d: string) => node.appendChild(svg("path", { class: cls, d }));
  path("track", arc(cx, cy, r, A0, A1));
  path("near", arc(cx, cy, r + 9, at(CAUTION_SHARE), A1));
  path(`fill${near ? " fill--near" : ""}`, arc(cx, cy, r, A0, at(share)));
  const [lx0, ly0] = polar(cx, cy, r - 8, A1);
  const [lx1, ly1] = polar(cx, cy, r + 13, A1);
  node.appendChild(svg("line", { class: "limit", x1: lx0.toFixed(2), y1: ly0.toFixed(2), x2: lx1.toFixed(2), y2: ly1.toFixed(2) }));
  if (v.forecastUsd !== null && v.limitUsd > 0) {
    const [fx, fy] = polar(cx, cy, r + 9, at(v.forecastUsd / v.limitUsd));
    node.appendChild(svg("circle", { class: "forecast", cx: fx.toFixed(2), cy: fy.toFixed(2), r: 4 }));
  }
  const text = (cls: string, y: number, value: string) => {
    const t = svg("text", { class: cls, x: cx, y, "text-anchor": "middle" });
    t.textContent = value;
    node.appendChild(t);
  };
  text("val", cy + 4, usd(v.todayUsd));
  text("sub", cy + 22, `OF ${usdShort(v.limitUsd)} LIMIT`);
  return node;
}

/** "◦ $68 forecast by midnight", or null without a burn rate. */
const forecastText = (v: SpendView): string | null => (v.forecastUsd === null ? null : `◦ ${usdShort(Math.round(v.forecastUsd))}`);

/** The phone's strip: spend of the limit, a bullet bar with the red band and a forecast tick. */
function spendStripCompact(v: SpendView, open = false): HTMLElement {
  const pct = (n: number) => `${Math.round(Math.min(1, Math.max(0, n)) * 1000) / 10}%`;
  const bar = el("div", { class: "oc-spend__bar", attrs: { role: "img", "aria-label": `Spend ${usd(v.todayUsd)} of ${usdShort(v.limitUsd)}` } }, el("span"), v.forecastUsd === null ? null : el("i"));
  bar.style.setProperty("--near", pct(CAUTION_SHARE));
  bar.style.setProperty("--v", pct(v.limitUsd > 0 ? v.todayUsd / v.limitUsd : 0));
  if (v.forecastUsd !== null) bar.style.setProperty("--f", pct(v.limitUsd > 0 ? v.forecastUsd / v.limitUsd : 0));
  const forecast = forecastText(v);
  // On a phone the dial is hidden and this strip is the toggle, so the detail stays reachable.
  const strip = el(
    "button",
    { class: "oc-spend__strip", attrs: { type: "button", "data-spend-toggle": open ? "hide" : "show", "aria-expanded": open ? "true" : "false", "aria-controls": SPEND_DETAIL_ID } },
    el(
      "div",
      { class: "oc-spend__row" },
      el("span", {}, el("b", {}, usd(v.todayUsd)), ` of ${usdShort(v.limitUsd)}`),
      el("span", {}, forecast === null ? v.runwayLine : `${forecast} by midnight · ${v.runwayLine}`),
    ),
    bar,
  );
  for (const [k, val] of Object.entries({ background: "none", border: "0", padding: "0", margin: "0", color: "inherit", cursor: "pointer", font: "inherit", textAlign: "left" })) strip.style.setProperty(k === "textAlign" ? "text-align" : k, val);
  return strip;
}

/** The spend panel: the dial, its footer and the phone strip. Spend is the factory's, whatever the scope. */
export function spendPanel(v: SpendView, options: { wide?: boolean; open?: boolean } = {}): HTMLElement {
  const forecast = forecastText(v);
  const foot = el(
    "div",
    { class: "oc-spend__foot", attrs: { "data-part": "spend-foot" } },
    forecast === null ? null : el("span", {}, "◦ ", el("b", {}, usdShort(Math.round(v.forecastUsd ?? 0))), " forecast by midnight · ", v.runwayLine),
    forecast === null ? el("span", {}, v.runwayLine) : null,
  );
  // The dial opens the full gauge: a button, so Enter and Space work and Escape closes (the page listens).
  const open = options.open === true;
  const dial = el(
    "button",
    { attrs: { type: "button", "data-spend-toggle": open ? "hide" : "show", "aria-expanded": open ? "true" : "false", "aria-controls": SPEND_DETAIL_ID, "aria-label": `${open ? "Hide" : "Show"} the full spend gauge` } },
    spendDial(v),
  );
  for (const [k, val] of Object.entries({ background: "none", border: "0", padding: "0", margin: "0", color: "inherit", cursor: "pointer", display: "block", width: "100%" })) dial.style.setProperty(k, val);
  const head = el(
    "div",
    { class: "oc-sect" },
    el("span", { class: "oc-cap" }, "SPEND / TODAY"),
    el("span", { class: "oc-sect__end" }, "API-equivalent"),
  );
  head.style.setProperty("align-self", "stretch");
  const panel = el("div", { class: "oc-panel oc-spend", attrs: { "data-part": "spend" } }, head, dial, spendStripCompact(v, open), foot);
  // Without the 24-hour panel the dial takes its column too.
  if (options.wide === true) panel.style.setProperty("grid-column", "span 2");
  return panel;
}

// ---- Last 24 hours ----------------------------------------------------------------

function fig(label: string, n: string, sub: string | null): HTMLElement {
  return el("div", { class: "oc-fig" }, el("span", { class: "oc-fig__label" }, label), el("span", { class: "oc-fig__n" }, n), sub === null ? null : el("span", { class: "oc-fig__sub" }, sub));
}

/** The last-24-hours panel and the link to History, or null when the feed sends no `last24h`. */
export function dayPanel(last: Factory["last24h"], scope: string): HTMLElement | null {
  if (last === undefined) return null;
  const link = el("a", { class: "oc-link", attrs: { href: historyHref(scope), "data-part": "history-link" } }, "History and trends →");
  link.style.setProperty("margin-top", "10px");
  return el(
    "div",
    { class: "oc-panel", attrs: { "data-part": "last24h" } },
    el("div", { class: "oc-sect" }, el("span", { class: "oc-cap" }, "LAST 24 HOURS")),
    el(
      "div",
      { class: "oc-day" },
      fig("PRs merged", String(last.merged), null),
      fig("Runs finished", String(last.runsFinished), last.failed > 0 ? `${last.failed} failed` : null),
      fig("Spend", usd(last.costUsd), null),
      fig("Sent back", String(last.sentBack), null),
    ),
    link,
  );
}

// ---- The band ----------------------------------------------------------------------

/**
 * What the page draws above the cards: the chip row, then the band. `wide` is the
 * desktop layout, where the dial may span two columns; the phone's band is one column.
 */
export function cockpit(
  s: Snapshot,
  scopeKey: string | null,
  now: number,
  options: { wide: boolean; /** The expanded spend view, when the operator has opened it. */ detail?: HTMLElement | null; queueOpen?: boolean },
): { nav: HTMLElement | null; band: HTMLElement; chip: ScopeChip; view: Snapshot; sheet: HTMLElement | null } {
  const { chip, chips, view } = scopeOf(s, scopeKey);
  const day = dayPanel(s.factory.last24h, chip.key);
  const children: Child[] = [workPanel(workView(view, now), chip.key, { idle: idleLines(chip, s), queueOpen: options.queueOpen === true }), spendPanel(spendView(s.factory, now), { wide: options.wide && day === null, open: options.detail != null }), day];
  const band = el("section", { class: "oc-cockpit", attrs: { "aria-label": "Cockpit", "data-part": "cockpit" } });
  append(band, ...children);
  if (options.detail != null) {
    options.detail.id = SPEND_DETAIL_ID;
    options.detail.style.setProperty("grid-column", "1 / -1");
    band.appendChild(options.detail);
  }
  return { nav: scopeNav(chips), band, chip, view, sheet: options.queueOpen === true ? queueSheet(view, chip) : null };
}
