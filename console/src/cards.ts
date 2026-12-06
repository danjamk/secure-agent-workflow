/// <reference lib="dom" />
/**
 * The Phase 2 Running and Recent cards (plan C-4, `console/design/components/StackCard.md`).
 *
 * A running card is three lines: a pulsing dot, the reference and the stage; the
 * title; a thin budget bar with the model. On the right are the elapsed time and
 * Stop, which stays press-and-hold (`stop.ts`). A recent card has no control: a
 * badge (MERGED, SENT BACK, FAILED, DEPLOYED, ROLLED BACK), the reference and how
 * long ago, the title, then duration and cost.
 *
 * Every Phase 2 field is optional: no `stage` reads as the run state, no budget
 * leaves the bar out, no cost leaves it off. Classes come from
 * `console/design/components.css`; nothing here sets a colour. The console never
 * approves or merges: the reference leaves for GitHub.
 */
import type { Deploy, DeployComponent, Run } from "./api.js";
import { repoLabel, usd } from "./components.js";
import { el, githubHref, OUT_ATTRS } from "./dom.js";
import type { StopView } from "./stop.js";
import { duration } from "./view.js";

const MINUTE = 60_000;

/** The budget bar turns red from here. */
export const BUDGET_HIGH_PCT = 80;

/** "just now", "18 min ago", "1 h ago", "2 d ago". */
export function ago(at: string | number, now: number): string {
  const minutes = Math.max(0, Math.floor((now - (typeof at === "number" ? at : Date.parse(at))) / MINUTE));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  return `${Math.floor(minutes / (24 * 60))} d ago`;
}

/** Sets inline styles through the CSSOM, which the CSP allows. */
export function setStyles<T extends HTMLElement>(node: T, props: Record<string, string>): T {
  for (const [name, value] of Object.entries(props)) node.style.setProperty(name, value);
  return node;
}

/**
 * A card's reference: the repo (which may shorten with an ellipsis) and the number
 * (`what`, such as "PR 276 · 228"), which never shrinks and never truncates.
 * `href` null leaves it as text.
 */
export function cardReference(prefix: string, repo: string, what: string, href: string | null, attrs: Record<string, string> = {}): HTMLElement {
  const name = setStyles(el("span", { attrs: { "data-part": "repo" } }, `${prefix}${repoLabel(repo)}`), {
    "flex-shrink": "1",
    "min-width": "0",
    overflow: "hidden",
    "text-overflow": "ellipsis",
    "white-space": "nowrap",
  });
  const number = setStyles(el("span", { attrs: { "data-part": "number" } }, what), { "flex-shrink": "0", "white-space": "nowrap" });
  const common = { "data-part": "reference", ...attrs };
  const node =
    href === null
      ? el("span", { class: "oc-card__ref", attrs: common }, name, " ", number)
      : el("a", { class: "oc-issue", attrs: { href, ...common } }, name, " ", number);
  // The reference shrinks to the row (the stylesheet's flex: 0 1 auto); inside it only the repo
  // span gives way, so the number is never what is cut.
  return setStyles(node, { display: "flex", gap: "0.4ch", "min-width": "0" });
}

/** A card's title row: it wraps to two lines before it cuts (the stylesheet's is one clipped line). */
export function titleRow(...children: Array<Node | string>): HTMLElement {
  return setStyles(el("div", { class: "oc-card__l2" }, ...children), {
    display: "-webkit-box",
    "-webkit-box-orient": "vertical",
    "-webkit-line-clamp": "2",
    "white-space": "normal",
    "overflow-wrap": "anywhere",
  });
}

/** "kit #88", with the source first on a combined feed (the same repo may be worked from two hosts). */
function reference(run: Run): HTMLElement {
  const prefix = run.source === undefined ? "" : `${run.source} · `;
  const href = githubHref(run.prUrl ?? run.issue.url) ?? githubHref(run.issue.url);
  return cardReference(prefix, run.repo, `#${run.issue.number}`, href, href === null ? {} : OUT_ATTRS);
}

// ---- Running -------------------------------------------------------------------

export type RunningCardOptions = {
  now: number;
  /** Where Stop's state comes from. Without it the card draws no Stop. */
  stops?: StopView;
  /** Stop is only drawn when the feed has a stop route (`factory.stopAvailable`). Defaults to true. */
  stopAvailable?: boolean;
};

/** The stage the feed sent, else the run's state. */
export const stageOf = (run: Run): string => (run.stage !== undefined && run.stage.trim() !== "" ? run.stage.trim() : run.state);

/** Elapsed since the run started, to its end if it has one. */
export function elapsed(run: Run, now: number): string {
  const end = run.endedAt === null ? now : Date.parse(run.endedAt);
  return duration((end - Date.parse(run.startedAt)) / MINUTE);
}

/** The thin bar and its text: "61% · sonnet-5.5", with ▲ when the run escalated. No bar without a budget figure. */
function budget(run: Run): HTMLElement {
  const pct = run.budgetUsedPct;
  const text = [pct === null ? null : `${Math.round(pct)}%`, run.model || null].filter(Boolean).join(" · ") + (run.escalated ? " ▲" : "");
  const node = el("div", { class: `oc-budget${pct !== null && pct >= BUDGET_HIGH_PCT ? " oc-budget--high" : ""}`, attrs: { "data-part": "budget" } });
  if (pct !== null) {
    const fill = el("span");
    fill.style.setProperty("--v", `${Math.min(100, Math.max(0, pct))}%`);
    node.appendChild(
      el("span", { class: "oc-budget__bar", attrs: { role: "progressbar", "aria-label": "Budget used", "aria-valuemin": 0, "aria-valuemax": 100, "aria-valuenow": Math.round(pct) } }, fill),
    );
  }
  node.appendChild(el("span", { class: "oc-budget__n" }, text));
  return node;
}

/** One running run as a short card. */
export function runningCard(run: Run, options: RunningCardOptions): HTMLElement {
  const card = el("article", { class: "oc-card", attrs: { "data-part": "running-card", "data-run": run.id } });
  card.appendChild(
    el("div", { class: "oc-card__l1" }, el("span", { class: "oc-dot", attrs: { "aria-hidden": "true" } }), reference(run), el("span", { class: "oc-card__age", attrs: { "data-part": "stage" } }, stageOf(run))),
  );
  card.appendChild(titleRow(run.issue.title));
  card.appendChild(budget(run));
  const side = el("div", { class: "oc-card__side" }, el("span", { class: "oc-card__time", attrs: { "data-part": "elapsed" } }, elapsed(run, options.now)));
  if (options.stops !== undefined && options.stopAvailable !== false) side.appendChild(options.stops.control(run));
  card.appendChild(side);
  return card;
}

// ---- Recent --------------------------------------------------------------------

export type Badge = { word: string; cls: string };

export const BADGES = {
  merged: { word: "MERGED", cls: "oc-badge--merged" },
  sent: { word: "SENT BACK", cls: "oc-badge--sent" },
  failed: { word: "FAILED", cls: "oc-badge--failed" },
  deployed: { word: "DEPLOYED", cls: "oc-badge--deployed" },
  rolledback: { word: "ROLLED BACK", cls: "oc-badge--rolledback" },
} as const satisfies Record<string, Badge>;

/**
 * How a finished run ended. Merged and failed are the feed's states; a stopped
 * run counts as failed. A run that ended in any other state (blocked, in review)
 * was handed back to the operator, so it reads as sent back.
 */
export function badgeOf(run: Run): Badge {
  switch (run.state) {
    case "merged":
      return BADGES.merged;
    case "failed":
    case "stopped":
      return BADGES.failed;
    default:
      return BADGES.sent;
  }
}

const badge = (b: Badge) => el("span", { class: `oc-badge ${b.cls}`, attrs: { "data-part": "badge" } }, b.word);
const dot = (parts: Array<string | null | undefined | false>) => parts.filter(Boolean).join(" · ");

/** One finished run: badge, reference and how long ago; the title; duration and cost. */
export function recentCard(run: Run, options: { now: number }): HTMLElement {
  const card = el("article", { class: "oc-card oc-card--recent", attrs: { "data-part": "recent-card", "data-run": run.id } });
  const endedAt = run.endedAt ?? run.stoppedAt ?? run.startedAt;
  card.appendChild(el("div", { class: "oc-card__l1" }, badge(badgeOf(run)), reference(run), el("span", { class: "oc-card__age" }, ago(endedAt, options.now))));
  card.appendChild(titleRow(run.issue.title));
  card.appendChild(el("div", { class: "oc-card__l3", attrs: { "data-part": "figures" } }, dot([elapsed(run, Date.parse(endedAt)), run.costUsd === null ? null : usd(run.costUsd)])));
  return card;
}

/** The first seven characters of a commit SHA; null stays null. */
export const sha = (v: string | null) => (v === null ? null : v.slice(0, 7));

/** A deploy record: a component that has finished a deploy (`current`) or been rolled back, with the time it happened. */
export const isDeployRecord = (c: DeployComponent): c is DeployComponent & { at: string } => c.at !== null && (c.state === "current" || c.state === "rolled_back");

/** "deployed 4799384", or "rolled back a51f9e3 → 9c41d2e". */
export function deployLine(c: DeployComponent): string {
  if (c.state === "rolled_back") {
    const shas = c.ready !== null && c.running !== null && c.ready !== c.running ? `${sha(c.ready)} → ${sha(c.running)}` : sha(c.running ?? c.ready);
    return shas === null ? "rolled back" : `rolled back ${shas}`;
  }
  return c.running === null ? "deployed" : `deployed ${sha(c.running)}`;
}

/** A deploy record as a recent card: badge, the component, how long ago; the deploy line; the deployer's note and who. */
export function deployCard(c: DeployComponent & { at: string }, options: { now: number }): HTMLElement {
  const card = el("article", { class: "oc-card oc-card--recent", attrs: { "data-part": "recent-card", "data-deploy": c.key } });
  const rolled = c.state === "rolled_back";
  card.appendChild(el("div", { class: "oc-card__l1" }, badge(rolled ? BADGES.rolledback : BADGES.deployed), el("span", { attrs: { "data-part": "reference" } }, c.label), el("span", { class: "oc-card__age" }, ago(c.at, options.now))));
  card.appendChild(el("div", { class: "oc-card__l2" }, el("span", { class: "oc-mono" }, deployLine(c))));
  card.appendChild(el("div", { class: "oc-card__l3", attrs: { "data-part": "figures" } }, dot([c.note, c.by === null ? null : `@${c.by.replace(/^@/, "")}`])));
  return card;
}

export type RecentOptions = { now: number; deploy?: Deploy | undefined; limit?: number };

/** Finished runs and deploy records, newest first, the first `limit` (8) as cards, and how many more there are. */
export function recentCards(runs: Run[], options: RecentOptions): { cards: HTMLElement[]; more: number } {
  const entries: Array<{ at: number; make: () => HTMLElement }> = [];
  for (const run of runs) {
    if (run.state === "running" || run.state === "queued" || run.state === "waiting") continue;
    const at = Date.parse(run.endedAt ?? run.stoppedAt ?? run.startedAt);
    entries.push({ at, make: () => recentCard(run, options) });
  }
  for (const c of options.deploy?.components ?? []) {
    if (isDeployRecord(c)) entries.push({ at: Date.parse(c.at), make: () => deployCard(c, options) });
  }
  entries.sort((a, b) => b.at - a.at);
  const limit = options.limit ?? 8;
  return { cards: entries.slice(0, limit).map((e) => e.make()), more: Math.max(0, entries.length - limit) };
}
