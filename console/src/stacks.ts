/// <reference lib="dom" />
/**
 * The Phase 2 card stacks and the phone's tabs (plan C-5,
 * `console/design/screens/phase-2.md` section 4).
 *
 * Three stacks, Waiting on you, Running and Recent. From 1100px they are three
 * columns, from 700px two (Waiting on the left, Running above Recent), and under
 * 700px one panel at a time under a segmented control with counts, Waiting first.
 * The breakpoints are the stylesheet's (`components.css`); this file builds the
 * markup and, on the phone, marks the active stack and draws the tabs. Hit
 * targets are 44px under 1100px and on coarse pointers through `--hit`.
 *
 * Every Phase 2 field is optional: no `last24h` counts the Recent cards, no
 * `actionKind` derives the label (`waiting.ts`). The console never approves or
 * merges: a card's link leaves for GitHub.
 */
import type { Factory, Run, Runs, Waiting } from "./api.js";
import { recentCards, runningCard } from "./cards.js";
import { historyHref } from "./cockpit.js";
import { append, el, type Child } from "./dom.js";
import type { StopView } from "./stop.js";
import { nowView, pauseText, waitingView } from "./view.js";
import { waitingCard } from "./waiting.js";

export type StackTab = "waiting" | "running" | "recent";
export const TABS: readonly StackTab[] = ["waiting", "running", "recent"];
const TITLES: Record<StackTab, string> = { waiting: "Waiting on you", running: "Running", recent: "Recent" };
const TAB_WORDS: Record<StackTab, string> = { waiting: "Waiting", running: "Running", recent: "Recent" };

/** The least a touch target is. The stylesheet's `--hit` is the same 44px. */
export const HIT_PX = 44;

const DAY = 24 * 60 * 60_000;

type View = { waiting: Waiting; runs: Runs; factory: Factory };

export type StacksOptions = {
  /** The snapshot cut to the scope chip. */
  view: View;
  now: number;
  stops: StopView;
  /** The chosen chip's key and whether it covers every repo (the factory-wide `last24h` only fits then). */
  scope: { key: string; all: boolean };
  /** The phone: draw tabs and show one stack. */
  tabs: boolean;
  tab: StackTab;
  /** The feed is lost: cards dim. */
  lost: boolean;
  /** While lost, the time of the last fresh update; elapsed times stop there. Null when none has arrived. */
  asOf?: number | null;
  /** Extra lines under a run's card, such as the stop log. */
  detail?: (run: Run) => HTMLElement[];
};

const finished = (r: Run) => r.state !== "running" && r.state !== "queued" && r.state !== "waiting";

/** Finished runs from the last 24 hours. */
function lastDay(runs: Run[], now: number): Run[] {
  return runs.filter((r) => finished(r) && now - Date.parse(r.endedAt ?? r.stoppedAt ?? r.startedAt) <= DAY);
}

/** Running runs, longest running first. */
export function runningRuns(runs: Run[]): Run[] {
  return runs.filter((r) => r.state === "running").sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
}

export type StackCounts = Record<StackTab, number>;

/**
 * The tab counts. Recent is `last24h.runsFinished` when the feed sends it for
 * every repo, else the number of finished runs and deploys in the last day.
 */
export function stackCounts(o: Pick<StacksOptions, "view" | "now" | "scope">): StackCounts {
  const waiting = waitingView(o.view.waiting, o.view.factory).cards.filter((c) => "item" in c && c.item !== undefined).length;
  const last = o.view.factory.last24h;
  const recent = o.scope.all && last !== undefined ? last.runsFinished : recentCards(lastDay(o.view.runs.runs, o.now), { now: o.now, deploy: o.view.factory.deploy, limit: Infinity }).cards.length;
  return { waiting, running: runningRuns(o.view.runs.runs).length, recent };
}

function column(tab: StackTab, count: number, active: boolean, ...children: Child[]): HTMLElement {
  const col = el(
    "section",
    { class: `oc-stackcol oc-stackcol--${tab}`, attrs: { "data-tab": tab, "data-part": `stack-${tab}`, role: "tabpanel", "aria-labelledby": `oc-tab-${tab}` } },
    el("h2", { class: "oc-stackcol__head" }, TITLES[tab], el("span", { class: "oc-stackcol__n", attrs: { "data-part": `${tab}-count` } }, String(count))),
    ...children,
  );
  if (active) col.setAttribute("data-active", "");
  return col;
}

const empty = (part: string, title: string, ...lines: string[]) =>
  el("div", { class: "oc-panel", attrs: { "data-part": part } }, el("div", { class: "oc-card__l2" }, title), ...lines.map((l) => el("div", { class: "oc-card__l3", attrs: { "data-part": `${part}-note` } }, l)));

function dim<T extends HTMLElement>(node: T, lost: boolean): T {
  if (lost) node.classList.add("oc-degraded");
  return node;
}

/** The segmented control: "Waiting ■ 6 · Running 3 · Recent 21". Each tab is 44px high. */
export function tabBar(counts: StackCounts, selected: StackTab): HTMLElement {
  const bar = el("div", { class: "oc-tabs", attrs: { role: "tablist", "aria-label": "Stacks", "data-part": "tabs" } });
  for (const tab of TABS) {
    const n = el("span", { class: `oc-tab__n${tab === "waiting" && counts.waiting > 0 ? " oc-tab__n--needs" : ""}`, attrs: { "data-part": `tab-count-${tab}` } }, String(counts[tab]));
    const button = el(
      "button",
      { class: "oc-tab", attrs: { type: "button", role: "tab", id: `oc-tab-${tab}`, "data-tab-select": tab, "aria-selected": tab === selected ? "true" : "false" } },
      TAB_WORDS[tab],
      n,
    );
    button.style.setProperty("min-height", `${HIT_PX}px`);
    append(bar, button);
  }
  return bar;
}

/** The three stacks, with the tab bar above them on the phone. */
export function stacks(o: StacksOptions): HTMLElement {
  const { view, now, stops, lost } = o;
  const counts = stackCounts(o);
  const last = view.factory.last24h;

  const items = waitingView(view.waiting, view.factory).cards.flatMap((c) => ("item" in c && c.item !== undefined ? [c.item] : []));
  const waitingCards = items.map((item) => dim(waitingCard(item, { now }), lost));
  const merged = o.scope.all && last !== undefined ? last.merged : null;

  const running = runningRuns(view.runs.runs);
  const withDetail = (card: HTMLElement, run: Run) => {
    card.setAttribute("data-state", run.state);
    const extra = o.detail?.(run) ?? [];
    if (extra.length > 0) {
      const box = el("div", { attrs: { "data-part": "run-detail" } }, ...extra);
      box.style.setProperty("grid-column", "1 / -1");
      append(card, box);
    }
    if (o.tabs) for (const stop of card.querySelectorAll<HTMLElement>(".oc-stop")) stop.style.setProperty("height", `${HIT_PX}px`);
    return dim(card, lost);
  };
  const runningCards = running.map((run) => {
    const clock = lost && o.asOf != null ? o.asOf : now;
    const card = withDetail(runningCard(run, { now: clock, stops, stopAvailable: view.factory.stopAvailable }), run);
    // A lost feed can't say the run is still running.
    if (lost) {
      for (const stage of card.querySelectorAll('[data-part="stage"]')) stage.textContent = "running?";
      for (const t of card.querySelectorAll<HTMLElement>('[data-part="elapsed"]')) {
        t.classList.add("oc-stale");
        t.style.setProperty("text-decoration", "line-through");
      }
    }
    return card;
  });
  const pauses = nowView(view.runs, view.factory).pauses;

  const { cards: recent, more } = recentCards(lastDay(view.runs.runs, now), { now, deploy: view.factory.deploy });
  const byId = new Map(view.runs.runs.map((r) => [r.id, r]));
  const recentNodes: HTMLElement[] = recent.map((c) => {
    const run = byId.get(c.getAttribute("data-run") ?? "");
    return run === undefined ? dim(c, lost) : withDetail(c, run);
  });
  if (more > 0) {
    recentNodes.push(el("a", { class: "oc-stackcol__more", attrs: { href: historyHref(o.scope.key), "data-part": "recent-more" } }, `${more} more today · History →`));
  }

  const active = (tab: StackTab) => o.tabs && o.tab === tab;
  const grid = el(
    "div",
    { class: "oc-stacks", attrs: { "data-part": "stacks" } },
    column("waiting", counts.waiting, active("waiting"), ...(waitingCards.length > 0 ? waitingCards : [dim(stripNote(empty("waiting-empty", "Nothing waiting on you.", merged === null ? "" : `${merged} merged in the last 24 hours.`)), lost)])),
    column(
      "running",
      counts.running,
      active("running"),
      ...(runningCards.length > 0
        ? runningCards
        : [dim(empty("running-empty", "Nothing running", ...pauses.map(({ source, pause }) => `${source ?? "Queue"} ${pauseText(pause)}`)), lost)]),
    ),
    column("recent", counts.recent, active("recent"), ...(recentNodes.length > 0 ? recentNodes : [dim(empty("recent-empty", "Nothing finished in the last 24 hours."), lost)])),
  );
  const wrap = el("div", { attrs: { "data-part": "stacks-block" } }, o.tabs ? tabBar(counts, o.tab) : null, grid);
  wrap.style.setProperty("display", "flex");
  wrap.style.setProperty("flex-direction", "column");
  wrap.style.setProperty("gap", "12px");
  return wrap;
}

/** Drops an empty context line. */
function stripNote(node: HTMLElement): HTMLElement {
  for (const note of node.querySelectorAll<HTMLElement>('[data-part$="-note"]')) if (note.textContent === "") note.remove();
  return node;
}
