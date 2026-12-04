/**
 * The Phase 1 components (W1-3): render functions that return DOM nodes with
 * `components.css` classes, per `console/design/components/` and the copy in
 * `console/design/reference/`. They take W1-2's view model and the route
 * contract's types, and hold no state: the caller renders again on change.
 *
 * Run data is written by agents, so it reaches the page only through `el()`
 * (text nodes and attributes), and links only through `githubHref` and
 * `logHref`. Styles are set through the CSSOM, never a `style` attribute, which
 * the console's CSP blocks. Nothing here approves or merges: approve, reply and
 * every other action except Stop are links out to GitHub.
 */
import type { Factory, Pause, Run, RunState, WaitingItem, WaitReasonKind } from "./api.js";
import { append, el, githubHref, logHref, OUT_ATTRS, svg, type Child } from "./dom.js";
import {
  API_EQUIVALENT_NOTE,
  duration,
  clock,
  utcTitle,
  type FeedState,
  type ShareSegment,
  type SubscriptionView,
  type WaitingCard,
} from "./view.js";

const MINUTE = 60_000;

// ---- Formatting ------------------------------------------------------------

/** An alarm's age: "4m", "5h", "2d". */
export function age(since: string, now: number): string {
  const minutes = Math.max(0, Math.floor((now - Date.parse(since)) / MINUTE));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)}h`;
  return `${Math.floor(minutes / (24 * 60))}d`;
}

/** "9:41:02 AM CST": the time on a log step, in the browser's time zone. */
export function localTime(at: string): string {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZoneName: "short" })
    .format(Date.parse(at))
    .replace(/\u202f/g, " ");
}

/** "$4.06". */
export const usd = (value: number) => `$${value.toFixed(2)}`;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Sets CSS properties through the CSSOM, which the CSP allows. */
function style(node: HTMLElement, props: Record<string, string>): void {
  for (const [name, value] of Object.entries(props)) node.style.setProperty(name, value);
}

const pct = (fraction: number) => `${Math.round(Math.min(1, Math.max(0, fraction)) * 1000) / 10}%`;

// ---- StatusGlyph -----------------------------------------------------------

/** The glyph and color for each run state. `in review` shows the approval diamond. */
export type Glyph = "running" | "queued" | "waiting" | "blocked" | "approval" | "failed" | "merged" | "stopped";

export const GLYPH: Record<RunState, Glyph> = {
  queued: "queued",
  waiting: "waiting",
  running: "running",
  blocked: "blocked",
  "in review": "approval",
  merged: "merged",
  failed: "failed",
  stopped: "stopped",
};

function glyphSvg(glyph: Glyph): SVGElement {
  const shape = (() => {
    const fill = { fill: "currentColor" };
    const ring = { fill: "none", stroke: "currentColor", "stroke-width": "1.5" };
    switch (glyph) {
      case "running":
        return [svg("circle", { cx: 5, cy: 5, r: 4, ...fill })];
      case "queued":
      case "waiting":
        return [svg("circle", { cx: 5, cy: 5, r: 3.5, ...ring })];
      case "blocked":
        return [svg("path", { d: "M5 .8 9.6 9.2H.4Z", ...fill })];
      case "approval":
        return [svg("path", { d: "M5 .3 9.7 5 5 9.7.3 5Z", ...fill })];
      case "failed":
        return [svg("rect", { x: 1, y: 1, width: 8, height: 8, ...fill })];
      case "merged":
        return [svg("circle", { cx: 5, cy: 5, r: 3.75, ...ring }), svg("circle", { cx: 5, cy: 5, r: 1.6, ...fill })];
      case "stopped":
        return [svg("rect", { x: 1.5, y: 1.5, width: 7, height: 7, ...ring })];
    }
  })();
  return svg("svg", { viewBox: "0 0 10 10", "aria-hidden": "true" }, ...shape);
}

/**
 * A run state as glyph and word. The word defaults to the state; a lost feed
 * passes "running?".
 */
export function statusGlyph(state: RunState, word: string = state): HTMLElement {
  const glyph = GLYPH[state];
  return el("span", { class: `oc-status oc-status--${glyph}` }, glyphSvg(glyph), el("span", {}, word));
}

// ---- Key -------------------------------------------------------------------

/**
 * An outlined key that leaves the console for GitHub, with the CSS's trailing
 * ↗. Null when the href isn't on GitHub (or, with `log`, isn't the run's log),
 * so an unsafe link never renders.
 */
export function linkOut(
  label: string,
  href: string | null | undefined,
  options: { chip?: boolean; log?: boolean } = {},
): HTMLAnchorElement | null {
  const safe = options.log ? logHref(href) : githubHref(href);
  if (safe === null) return null;
  const cls = `oc-key oc-key--out${options.chip ? " oc-key--chip" : ""}`;
  return el("a", { class: cls, attrs: { href: safe, ...OUT_ATTRS } }, label);
}

/** A plain text link-out, as in run rows and the hover card: "PR ↗". */
export function textLink(
  label: string,
  href: string | null | undefined,
  options: { log?: boolean } = {},
): HTMLAnchorElement | null {
  const safe = options.log ? logHref(href) : githubHref(href);
  if (safe === null) return null;
  const a = el("a", { attrs: { href: safe, ...OUT_ATTRS } }, `${label} ↗`);
  // Without this the browser's default link blue lands on the navy ground (#151).
  // Underline and weight mark it as a link; colour is not the only cue.
  style(a, { color: "var(--text-1)", "font-weight": "500", "text-decoration": "underline", "text-underline-offset": "2px" });
  return a;
}

/** An in-console key: secondary, or the one primary key on a view. Never approve or merge. */
export function key(label: string, options: { primary?: boolean; disabled?: boolean } = {}): HTMLButtonElement {
  const cls = `oc-key${options.primary ? " oc-key--primary" : ""}`;
  return el("button", { class: cls, attrs: { type: "button", disabled: options.disabled ?? false } }, label);
}

// ---- IssueToken ------------------------------------------------------------

const TOKEN: Record<RunState, string> = {
  queued: "oc-token",
  waiting: "oc-token",
  running: "oc-token oc-token--running",
  blocked: "oc-token oc-token--blocked",
  "in review": "oc-token oc-token--approval",
  failed: "oc-token oc-token--failed",
  merged: "oc-token oc-token--merged",
  stopped: "oc-token oc-token--stopped",
};

export type WaitReason = { kind: WaitReasonKind; detail: string };

/**
 * The reason a waiting token shows on the line. Factory-wide reasons come
 * first, since they're why nothing starts now; the rest go in the hover card.
 */
const REASON_ORDER: WaitReasonKind[] = ["paused", "spend", "blocker", "area_lock", "slot", "other"];

export function primaryReason(reasons: WaitReason[]): WaitReason | null {
  return [...reasons].sort((a, b) => REASON_ORDER.indexOf(a.kind) - REASON_ORDER.indexOf(b.kind))[0] ?? null;
}

/** "blocker #42", "lock area:orchestrator", "slot", "spend", "paused". */
export function reasonBadge(reason: WaitReason): HTMLElement {
  const issue = reason.detail.match(/#\d+/)?.[0];
  const area = reason.detail.match(/area:[\w.-]+/)?.[0];
  const text =
    reason.kind === "blocker"
      ? `blocker${issue ? ` ${issue}` : ""}`
      : reason.kind === "area_lock"
        ? `lock${area ? ` ${area}` : ""}`
        : reason.kind;
  const cls = reason.kind === "area_lock" ? "oc-reason oc-reason--lock" : "oc-reason";
  return el("span", { class: cls, attrs: { title: reason.detail } }, text);
}

/** The repo name without its owner: "reference-build" for "owner/reference-build". */
export function repoLabel(repo: string): string {
  return repo.slice(repo.lastIndexOf("/") + 1);
}

/** "reference-build #9": issue numbers from different repos look alike, so the repo goes first. */
export function issueRef(repo: string, number: number): string {
  return `${repoLabel(repo)} #${number}`;
}

/** The repo label and issue number, treated by state. A link to the issue in Phase 1. */
export function issueToken(issue: { number: number; url: string }, state: RunState, repo: string): HTMLElement {
  const href = githubHref(issue.url);
  const parts = [el("span", { class: "oc-repo" }, repoLabel(repo)), ` #${issue.number}`];
  return href === null
    ? el("span", { class: TOKEN[state] }, ...parts)
    : el("a", { class: TOKEN[state], attrs: { href, ...OUT_ATTRS } }, ...parts);
}

/**
 * A row's one identifier: "reference-build #9" as plain text in the text face,
 * linked to the issue. `oc-issue` underlines it on hover and focus only (#169).
 */
export function issueLink(issue: { number: number; url: string }, repo: string): HTMLElement {
  const href = githubHref(issue.url);
  const label = issueRef(repo, issue.number);
  return href === null
    ? el("span", { class: "oc-issue" }, label)
    : el("a", { class: "oc-issue", attrs: { href, ...OUT_ATTRS } }, label);
}

/** What the hover card shows. Every field but the first five is optional data. */
export type HoverIssue = {
  number: number;
  title: string;
  url: string;
  repo: string;
  state: RunState;
  elapsedMinutes: number | null;
  milestone: string | null;
  area: string | null;
  holdsLock: boolean | null;
  profile: string | null;
  expectedTier: 1 | 2 | 3 | null;
  budgetUsedPct: number | null;
  reasons: WaitReason[];
  blocks: number[];
  prUrl: string | null;
  logUrl: string | null;
};

/** A run's hover card data. Elapsed runs to `endedAt`, or to `now` while it runs. */
export function runHover(run: Run, now: number, reasons: WaitReason[] = []): HoverIssue {
  const end = run.endedAt === null ? now : Date.parse(run.endedAt);
  return {
    number: run.issue.number,
    title: run.issue.title,
    url: run.issue.url,
    repo: run.repo,
    state: run.state,
    elapsedMinutes: (end - Date.parse(run.startedAt)) / MINUTE,
    milestone: run.issue.milestone,
    area: run.issue.area,
    holdsLock: run.issue.holdsLock,
    profile: run.profile,
    expectedTier: run.issue.expectedTier,
    budgetUsedPct: run.budgetUsedPct,
    reasons,
    blocks: run.issue.blocks,
    prUrl: run.prUrl,
    logUrl: run.logUrl,
  };
}

/** A queued issue's hover card data, from `factory.queue`. */
export function queuedHover(item: Factory["queue"][number]): HoverIssue {
  return {
    number: item.issue.number,
    title: item.issue.title,
    url: item.issue.url,
    repo: item.repo,
    state: "queued",
    elapsedMinutes: null,
    milestone: null,
    area: null,
    holdsLock: null,
    profile: null,
    expectedTier: null,
    budgetUsedPct: null,
    reasons: item.reasons,
    blocks: [],
    prUrl: null,
    logUrl: null,
  };
}

let hoverIds = 0;

/** The hover card (`oc-hover`). The CSS shows it on hover or focus, on devices with hover. */
export function issueHoverCard(h: HoverIssue, options: { id?: string; open?: boolean } = {}): HTMLElement {
  const rows: Array<[string, string]> = [];
  rows.push(["state", h.elapsedMinutes === null ? h.state : `${h.state} · ${duration(h.elapsedMinutes)}`]);
  rows.push(["repo", h.repo]);
  if (h.milestone) rows.push(["wave", h.milestone]);
  if (h.area) {
    const waitsOnLock = h.reasons.some((r) => r.kind === "area_lock");
    rows.push(["area", h.holdsLock ? `${h.area} (holds lock)` : waitsOnLock ? `${h.area} (waits on lock)` : h.area]);
  }
  if (h.profile) rows.push(["profile", `run:${h.profile}`]);
  if (h.expectedTier !== null) rows.push(["tier", `${h.expectedTier} expected`]);
  if (h.budgetUsedPct !== null) rows.push(["budget", `${Math.round(h.budgetUsedPct)}% used`]);
  if (h.reasons.length > 0) rows.push(["waits on", h.reasons.map((r) => r.detail).join(" · ")]);
  if (h.blocks.length > 0) rows.push(["blocks", h.blocks.map((n) => `#${n}`).join(", ")]);

  const grid = el("dl", { class: "oc-hover__grid" });
  style(grid, { margin: "0" });
  for (const [term, value] of rows) append(grid, el("dt", {}, term), el("dd", {}, value));

  const links = [
    textLink("issue", h.url),
    textLink("PR", h.prUrl),
    textLink("log", h.logUrl, { log: true }),
  ].filter((a): a is HTMLAnchorElement => a !== null);
  const foot = el("div", { class: "oc-hover__foot" });
  links.forEach((a, i) => append(foot, i > 0 ? " · " : null, a));

  return el(
    "div",
    {
      class: `oc-hover${options.open ? " oc-hover--open" : ""}`,
      attrs: { role: "tooltip", id: options.id ?? `oc-hover-${++hoverIds}` },
    },
    el("div", { class: "oc-hover__title" }, `${issueRef(h.repo, h.number)} ${h.title}`),
    grid,
    links.length > 0 ? foot : null,
  );
}

/**
 * A token with its hover card in `oc-tokenwrap`, plus the primary wait reason
 * badge for a queued or waiting issue (`badge: false` leaves it off, for a row
 * that words its own reason).
 */
export function issueTokenWithHover(h: HoverIssue, options: { open?: boolean; badge?: boolean } = {}): HTMLElement {
  const card = issueHoverCard(h, options);
  const token = issueToken(h, h.state, h.repo);
  token.setAttribute("aria-describedby", card.id);
  const waiting = h.state === "queued" || h.state === "waiting";
  const reason = waiting && options.badge !== false ? primaryReason(h.reasons) : null;
  const wrap = el("span", { class: "oc-tokenwrap" }, token, card);
  return reason ? el("span", {}, wrap, " ", reasonBadge(reason)) : wrap;
}

/** A row's identifier with its hover card, in `oc-tokenwrap`. No outline and no reason badge: the row words its own reason. */
export function issueLinkWithHover(h: HoverIssue, options: { open?: boolean } = {}): HTMLElement {
  const card = issueHoverCard(h, options);
  const link = issueLink(h, h.repo);
  link.setAttribute("aria-describedby", card.id);
  return el("span", { class: "oc-tokenwrap" }, link, card);
}

// ---- AlarmCard -------------------------------------------------------------

export type Density = "full" | "compact" | "row";

/**
 * Where "Queue in GitHub" goes when the caller has nothing better: open issues
 * labeled `agent:ready`, across the operator's repos.
 */
export const QUEUE_URL = "https://github.com/issues?q=is%3Aopen+is%3Aissue+label%3Aagent%3Aready";

export type AlarmOptions = {
  now: number;
  density?: Density;
  /** "Queue in GitHub" on paused cards. Must be on GitHub. */
  queueUrl?: string;
};

function tag(text: string, kind: "caution" | "tier" | "failed"): HTMLElement {
  const node = el("span", { class: kind === "tier" ? "oc-tag oc-tag--tier" : "oc-tag" }, text);
  // The design's failed tag has no class of its own: the reference sets these two.
  if (kind === "failed") style(node, { background: "var(--failed)", color: "var(--on-warning)" });
  return node;
}

/** "2, because it adds a dependency" → tier 2 and "adds a dependency", as the reference card reads. */
export function parseTierLine(line: string | null): { tier: number | null; reason: string | null } {
  if (line === null) return { tier: null, reason: null };
  const m = line.match(/^\s*\**(?:tier:?\**\s*)?([123])\b[,.]?\s*(?:because\s+)?(?:it\s+)?(.*)$/i);
  if (!m) return { tier: null, reason: line.trim() || null };
  return { tier: Number(m[1]), reason: m[2]?.trim() || null };
}

/**
 * One plain sentence from a reason or question: no Markdown, no leading
 * punctuation, and with cutAtColon, no detail after a colon (file lists live behind the Files
 * link). Null when nothing is left.
 */
export function plainReason(text: string | null | undefined, cutAtColon = false): string | null {
  if (!text) return null;
  // Code spans are lifted out first so bold/underscore passes can't touch globs or dunder names.
  const spans: string[] = [];
  let t = text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, (_m, code: string) => `\u0000${spans.push(code) - 1}\u0000`)
    // Markdown pairs only: **bold**, __bold__. Lone * _ ~ stay (globs, identifiers, paths).
    .replace(/(^|[\s(])\*\*([^*\s](?:[^*]*[^*\s])?)\*\*(?=[\s).,;:!?]|$)/g, "$1$2")
    .replace(/(^|\s)__([^_]+)__(?=\s|$)/g, "$1$2")
    .replace(/`/g, "")
    .replace(/^[\s:;,]+/, "");
  if (cutAtColon) {
    const colon = t.search(/:(\s|$)/);
    if (colon > 0) t = t.slice(0, colon);
    const open = t.lastIndexOf("(");
    if (open >= 0 && open > t.lastIndexOf(")")) t = t.slice(0, open);
  }
  const startsInCode = t.startsWith("\u0000");
  t = t.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => spans[Number(i)] ?? "");
  t = t.replace(/\s+/g, " ").trim().replace(/[\s:;,]+$/, "");
  if (!t) return null;
  return startsInCode ? t : t[0]!.toUpperCase() + t.slice(1);
}

/** The "Your move" line: what to do, and what follows. Null on a feed without `action`. */
function yourMove(item: WaitingItem): HTMLElement | null {
  const a = item.action;
  if (!a) return null;
  const line = el(
    "div",
    { class: "oc-alarm__move", attrs: { "data-part": "your-move" } },
    el("b", {}, "Your move: "),
    a.text,
    a.then ? ` Then ${/^[A-Z][a-z]/.test(a.then) ? a.then.charAt(0).toLowerCase() + a.then.slice(1) : a.then}` : "",
  );
  style(line, { "margin-top": "6px" });
  return line;
}

/** The card's primary button: the feed's verb when it gave one, else the fixed label. */
function primary(item: WaitingItem, fallback: string, href: string | null | undefined): HTMLAnchorElement | null {
  return linkOut(item.action?.verb?.trim() || fallback, href);
}

function positionBadge(n: number): HTMLElement {
  const badge = el("span", { attrs: { "data-part": "position" } }, String(n));
  style(badge, { "font-family": "var(--font-mono)", "font-weight": "700", "margin-right": "8px" });
  return badge;
}

function card(
  edge: "blocked" | "approval" | "alert",
  density: Density,
  parts: {
    head: Child[];
    title: Child[];
    meta: Child[];
    actions: Array<HTMLElement | null>;
    move?: HTMLElement | null;
    position?: number;
  },
): HTMLElement {
  const cls = ["oc-alarm", `oc-alarm--${edge}`, density === "full" ? null : `oc-alarm--${density}`]
    .filter(Boolean)
    .join(" ");
  const actions = parts.actions.filter((a): a is HTMLElement => a !== null);
  return el(
    "article",
    { class: cls },
    el(
      "div",
      { class: "oc-alarm__head" },
      parts.position === undefined
        ? null
        : positionBadge(parts.position),
      ...parts.head,
    ),
    el("div", { class: "oc-alarm__title" }, ...parts.title),
    parts.move ?? null,
    parts.meta.length > 0 ? el("div", { class: "oc-alarm__meta" }, ...parts.meta) : null,
    actions.length > 0 ? el("div", { class: "oc-alarm__actions" }, ...actions) : null,
  );
}

/** First line of a waiting card: the repo and the PR, or the issue when there's no PR yet. */
function whereLine(item: { source?: string; repo: string; issue: { number: number }; pr: { number: number } | null }): HTMLElement {
  const what = item.pr ? `PR #${item.pr.number}` : `issue #${item.issue.number}, no PR yet`;
  // On a combined feed the source comes first: the same repo may be worked from two hosts.
  const line = el("span", { class: "oc-alarm__where" }, `${item.source === undefined ? "" : `${item.source} · `}${repoLabel(item.repo)} · ${what}`);
  style(line, { display: "block", "font-weight": "600" });
  return line;
}

/** "#10 Title" with the number linking to the issue. */
function issueTitle(item: { issue: { number: number; title: string; url: string } }): Child[] {
  const href = githubHref(item.issue.url);
  const num = `#${item.issue.number}`;
  return [href === null ? num : el("a", { attrs: { href, ...OUT_ATTRS } }, num), ` ${item.issue.title}`];
}

const kindLabel = (text: string) => el("span", { class: "oc-alarm__kind" }, text);
const ageLabel = (since: string | null, now: number) =>
  since === null ? null : el("span", { class: "oc-alarm__age" }, age(since, now));
const dot = (parts: Array<string | null | false>) => parts.filter(Boolean).join(" · ");

/**
 * One thing that needs the operator. Blocked, approval and failed link out to
 * GitHub; a paused queue links to the queue. No answer chips in Phase 1 and
 * no acknowledge (console-phase-1.md, Gaps).
 */
export function alarmCard(c: WaitingCard, options: AlarmOptions): HTMLElement {
  const { now, density = "full" } = options;
  switch (c.kind) {
    case "blocked": {
      const { item } = c;
      return card("blocked", density, {
        position: c.position,
        move: yourMove(item),
        head: [tag("BLOCKED", "caution"), kindLabel("needs your answer"), ageLabel(c.since, now)],
        title: [whereLine(item), plainReason(item.question) ?? item.issue.title],
        meta: [el("b", {}, ...issueTitle({ issue: item.issue }).slice(0, 1)), ` ${dot([item.issue.title, item.issue.area])}`],
        actions: [
          primary(item, "Reply in GitHub", item.replyUrl ?? item.issue.url),
          el("span", { class: "oc-alarm__hint" }, "Reply on the issue to answer"),
        ],
      });
    }
    case "approval": {
      const { item } = c;
      const { tier, reason } = parseTierLine(item.pr?.tierLine ?? null);
      const pr = item.pr;
      return card("approval", density, {
        position: c.position,
        move: yourMove(item),
        head: [tag(tier === null ? "TIER" : `TIER ${tier}`, "tier"), kindLabel("approval in GitHub"), ageLabel(c.since, now)],
        title: [whereLine(item), ...issueTitle(item)],
        meta: plainReason(reason, true) ? [plainReason(reason, true)!] : [],
        actions: [
          primary(item, "Approve in GitHub", pr?.url),
          density === "full" && pr ? textLink("Files", `${pr.url}/files`) : null,
        ],
      });
    }
    case "failed": {
      const { item } = c;
      return card("alert", density, {
        position: c.position,
        move: yourMove(item),
        head: [
          tag("FAILED", "failed"),
          kindLabel(item.runs !== null && item.runs > 1 ? "gate failed after escalation" : "gate failed"),
          ageLabel(c.since, now),
        ],
        title: [whereLine(item), ...issueTitle(item)],
        meta: [
          dot([
            item.failedCheck ? `${item.failedCheck.name} failed` : null,
            item.profile,
            item.runs === null ? null : plural(item.runs, "run", "runs"),
            item.costUsd === null ? null : usd(item.costUsd),
          ]),
        ],
        actions: item.action
          ? item.failedCheck
          ? [primary(item, "Check run", item.failedCheck.url), item.pr ? textLink("PR", item.pr.url) : null]
          : [primary(item, "PR", item.pr?.url)]
          : [linkOut("Check run", item.failedCheck?.url), linkOut("PR", item.pr?.url)],
      });
    }
    case "queue-paused":
      return card("blocked", density, {
        head: [tag("QUEUE", "caution"), kindLabel("paused for spend")],
        title: [`${plural(c.queued, "issue", "issues")} queued behind the daily limit`],
        meta: [`raise the daily limit or wait for the reset at ${clock(c.resetsAt)}`],
        actions: [linkOut("Queue in GitHub", options.queueUrl ?? QUEUE_URL)],
      });
    case "paused": {
      const kind =
        c.reason === "spend"
          ? "paused for spend"
          : c.reason === "usage_limit"
            ? "paused at the usage limit"
            : c.by
              ? `paused by @${c.by}`
              : "paused by the operator";
      const until = c.until === null ? "until resumed" : `until ${clock(c.until)}`;
      return card("blocked", density, {
        head: [tag("QUEUE", "caution"), kindLabel(kind), ageLabel(c.since, now)],
        title: [
          c.reason === "spend"
            ? `${plural(c.queued, "issue", "issues")} queued behind the daily limit`
            : `${plural(c.queued, "issue", "issues")} queued while paused`,
        ],
        meta: [dot([c.note, until])],
        actions: [linkOut("Queue in GitHub", options.queueUrl ?? QUEUE_URL)],
      });
    }
  }
}

// ---- FeedStatus ------------------------------------------------------------

/** "00:14": minutes and seconds since the last update. */
export function sinceClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * The header's feed chip. Live shows the last update's local time unless
 * `clock` is false (the pager shows just "live").
 */
export function feedStatus(feed: FeedState, options: { clock?: boolean } = {}): HTMLElement {
  const dotEl = el("span", { class: "oc-feed__dot" });
  // Focusable in every state, so a redraw that restores focus by position stays on the chip.
  // The UTC time is on hover and focus.
  const focusable = options.clock === false ? null : "0";
  const fresh = "lastFreshAt" in feed && feed.lastFreshAt !== null ? utcTitle(feed.lastFreshAt) : null;
  switch (feed.state) {
    case "live":
      return el(
        "span",
        { class: "oc-feed", attrs: { role: "status", title: options.clock === false ? null : fresh, tabindex: focusable } },
        dotEl,
        options.clock === false ? "live" : `live · ${clock(feed.lastFreshAt)}`,
      );
    case "connecting":
      return el("span", { class: "oc-feed", attrs: { role: "status", tabindex: focusable } }, "connecting");
    case "lost":
      return el(
        "span",
        { class: "oc-feed oc-feed--lost", attrs: { role: "status", title: fresh, tabindex: focusable } },
        dotEl,
        "FEED LOST ",
        el("b", {}, feed.sinceMs === null ? "--:--" : sinceClock(feed.sinceMs)),
      );
  }
}

// ---- LogStep ---------------------------------------------------------------

export type LogStepData = {
  /** ISO time, shown in local time with the UTC time on hover. */
  at: string;
  summary: string;
  /** ✓, ✕, or … for a step still under way. */
  result?: "ok" | "bad" | "pending" | null;
  children?: string[];
};

/** Text with each upstream `[redacted]` as `oc-redacted`. Nothing is ever un-redacted. */
export function redactedText(text: string): Child[] {
  const out: Child[] = [];
  text.split("[redacted]").forEach((part, i) => {
    if (i > 0) out.push(el("span", { class: "oc-redacted" }, "[redacted]"));
    if (part) out.push(part);
  });
  return out;
}

const muted = (node: HTMLElement) => {
  style(node, { color: "var(--text-3)" });
  return node;
};

/** One step: time, a ▸/▾ disclosure when it has children, the result, the summary. */
export function logStep(step: LogStepData, options: { open?: boolean } = {}): HTMLElement {
  const result =
    step.result === "ok"
      ? el("span", { class: "oc-log__ok" }, "✓")
      : step.result === "bad"
        ? el("span", { class: "oc-log__bad" }, "✕")
        : step.result === "pending"
          ? muted(el("span", {}, "…"))
          : null;
  const summary = el("span", {}, ...redactedText(step.summary));
  if (step.result === "pending") muted(summary);

  const children = step.children ?? [];
  if (children.length === 0) {
    return el("div", { class: "oc-log__step" }, el("span", { class: "oc-log__time", attrs: { title: utcTitle(step.at), tabindex: "0" } }, localTime(step.at)), result, summary);
  }

  let open = options.open ?? false;
  const body = el("div", { attrs: { hidden: !open } }, ...children.map((c) => el("div", {}, ...redactedText(c))));
  style(body, { "padding-left": "8ch" });
  const toggle = el("button", { attrs: { type: "button", "aria-expanded": String(open) } }, open ? "▾" : "▸");
  style(toggle, { background: "none", border: "0", padding: "0", color: "inherit", font: "inherit", cursor: "pointer" });
  toggle.addEventListener("click", () => {
    open = !open;
    toggle.textContent = open ? "▾" : "▸";
    toggle.setAttribute("aria-expanded", String(open));
    body.hidden = !open;
  });
  return el(
    "div",
    {},
    el("div", { class: "oc-log__step" }, el("span", { class: "oc-log__time", attrs: { title: utcTitle(step.at), tabindex: "0" } }, localTime(step.at)), toggle, result, summary),
    body,
  );
}

/** Steps in a display well. */
export function logView(steps: LogStepData[]): HTMLElement {
  return el("div", { class: "oc-well oc-log" }, ...steps.map((s) => logStep(s)));
}

const STOP_DONE = { requested: "", token_revoked: "installation token revoked", sandbox_torn_down: "sandbox torn down" };
const STOP_NEXT = { requested: "", token_revoked: "revoking installation token", sandbox_torn_down: "tearing down sandbox" };
const STOP_ORDER = ["requested", "token_revoked", "sandbox_torn_down"] as const;

/**
 * A stop's sequence log from the run's `stopSteps`: requested, token revoked,
 * sandbox torn down. Until the run reports stopped, the next step shows as
 * under way, and while the feed is lost it says it confirms when the feed returns.
 */
export function stopSequence(run: Run, options: { feedLost?: boolean } = {}): LogStepData[] {
  const done = new Map(run.stopSteps.map((s) => [s.step, s.at]));
  const steps: LogStepData[] = [];
  let last: string | null = null;
  for (const step of STOP_ORDER) {
    const at = done.get(step);
    if (at === undefined) continue;
    last = at;
    steps.push(
      step === "requested"
        ? { at, summary: run.stoppedBy ? `agent:stop added by @${run.stoppedBy}` : "stop requested" }
        : { at, summary: STOP_DONE[step], result: "ok" },
    );
  }
  const next = STOP_ORDER.find((s) => s !== "requested" && !done.has(s));
  if (run.state !== "stopped" && last !== null && next !== undefined) {
    const summary = STOP_NEXT[next] + (options.feedLost ? " · confirms when the feed returns" : "");
    steps.push({ at: last, summary, result: "pending" });
  }
  return steps;
}

// ---- BulletBar -------------------------------------------------------------

/** Fill colors: the zone or the run state's hue. Only these, so no data reaches CSS. */
export type BulletZone = "running" | "waiting" | "blocked" | "approval" | "failed" | "merged" | "stopped";

export type BulletOptions = {
  /** The fill, 0 to 1 of the bar. */
  value: number;
  /** Where the safe band ends and the caution band ends, 0 to 1. Default: all safe. */
  safe?: number;
  caution?: number;
  /** The white target tick, 0 to 1. */
  target?: number | null;
  /** Draw the red limit at the right end. */
  limit?: boolean;
  zone?: BulletZone;
};

/** Just the bar, as in the pager's spend strip. */
export function bulletTrack(o: BulletOptions): HTMLElement {
  const bar = el("div", { class: "oc-bullet__bar" });
  style(bar, { "--safe": pct(o.safe ?? 1), "--caution": pct(o.caution ?? 1) });
  const fill = el("div", { class: "oc-bullet__fill" });
  style(fill, { "--v": pct(o.value), ...(o.zone ? { "--z": `var(--${o.zone})` } : {}) });
  append(bar, fill);
  if (o.target !== undefined && o.target !== null) {
    const tick = el("div", { class: "oc-bullet__target" });
    style(tick, { "--t": pct(o.target) });
    append(bar, tick);
  }
  if (o.limit) append(bar, el("div", { class: "oc-bullet__limit" }));
  return bar;
}

/** A label, the bar, and the value right-aligned: "#52 ███ $4.06". */
export function bulletBar(label: string, valueText: string, o: BulletOptions): HTMLElement {
  return el(
    "div",
    { class: "oc-bullet" },
    el("span", {}, label),
    bulletTrack(o),
    el("span", { class: "oc-bullet__val" }, valueText),
  );
}

// ---- Stop ------------------------------------------------------------------

export type StopState =
  | { kind: "idle" }
  /** `progress` 0 to 1 of the 1.5 s hold. */
  | { kind: "holding"; progress: number }
  | { kind: "stopping" }
  | { kind: "stopped" };

/** The ring's circumference: r = 7. */
const RING = 44;

/**
 * Stop's markup and ARIA state for one moment of the hold. Visual only: stop.ts
 * wires the hold and the stop route, and draws again on each change.
 */
export function stopControl(issue: number, state: StopState, options: { large?: boolean } = {}): HTMLButtonElement {
  const progress = state.kind === "idle" ? 0 : state.kind === "holding" ? Math.min(1, Math.max(0, state.progress)) : 1;
  const percent = Math.round(progress * 100);
  const ring = svg(
    "svg",
    { class: "oc-stop__ring", viewBox: "0 0 18 18", "aria-hidden": "true" },
    svg("circle", { class: "track", cx: 9, cy: 9, r: 7 }),
    svg("circle", {
      class: "fill",
      cx: 9,
      cy: 9,
      r: 7,
      "stroke-dasharray": `${Math.round(RING * progress * 10) / 10} ${RING}`,
    }),
    svg("rect", { class: "glyph", x: 6, y: 6, width: 6, height: 6, rx: 1 }),
  );

  const view = {
    idle: { label: "Hold to stop", aria: `Hold to stop run ${issue}`, cls: "" },
    holding: { label: `Keep holding · ${percent}%`, aria: `Keep holding to stop run ${issue}, ${percent}%`, cls: "" },
    stopping: { label: "Stopping…", aria: `Stopping run ${issue}`, cls: " oc-stop--stopping" },
    stopped: { label: "Stopped", aria: `Run ${issue} stopped`, cls: " oc-stop--stopped" },
  }[state.kind];

  const busy = state.kind === "stopping" || state.kind === "stopped";
  return el(
    "button",
    {
      class: `oc-stop${view.cls}${options.large ? " oc-stop--lg" : ""}`,
      attrs: {
        type: "button",
        "aria-label": view.aria,
        "aria-busy": state.kind === "stopping" ? "true" : null,
        "data-state": state.kind,
        disabled: busy,
      },
    },
    ring,
    view.label,
  );
}

/** What a live region announces on each change; nothing for idle and holding. */
export function stopAnnouncement(issue: number, state: StopState): string | null {
  return state.kind === "stopping" ? `Stopping run ${issue}` : state.kind === "stopped" ? `Run ${issue} stopped` : null;
}

// ---- Pause and Resume (ADR-013) --------------------------------------------

export type QueueKind = "pause" | "resume";

export type QueueControlState =
  | { kind: "idle" }
  /** `progress` 0 to 1 of the hold, the same 1.5 s as Stop. */
  | { kind: "holding"; progress: number }
  /** The request is sent or accepted; the feed hasn't shown the change yet. */
  | { kind: "busy" }
  /** The hold can't be started now; `why` says so. */
  | { kind: "blocked"; why: string };

/**
 * Pause's and Resume's button: Stop's pill and ring, with a pause or play mark
 * in the ring. Visual only: controls.ts wires the hold and the routes. `name`
 * is what the button acts on, for screen readers: the source, or "the queue".
 */
export function queueControl(action: QueueKind, name: string, state: QueueControlState, options: { large?: boolean } = {}): HTMLButtonElement {
  const progress = state.kind === "idle" || state.kind === "blocked" ? 0 : state.kind === "holding" ? Math.min(1, Math.max(0, state.progress)) : 1;
  const percent = Math.round(progress * 100);
  const mark =
    action === "pause"
      ? [svg("rect", { class: "glyph", x: 5.5, y: 5.5, width: 2.5, height: 7 }), svg("rect", { class: "glyph", x: 10, y: 5.5, width: 2.5, height: 7 })]
      : [svg("path", { class: "glyph", d: "M6.5 5 13 9 6.5 13z" })];
  const ring = svg(
    "svg",
    { class: "oc-stop__ring", viewBox: "0 0 18 18", "aria-hidden": "true" },
    svg("circle", { class: "track", cx: 9, cy: 9, r: 7 }),
    svg("circle", { class: "fill", cx: 9, cy: 9, r: 7, "stroke-dasharray": `${Math.round(RING * progress * 10) / 10} ${RING}` }),
    ...mark,
  );
  const verb = action === "pause" ? "pause" : "resume";
  const busyLabel = action === "pause" ? "Pausing…" : "Resuming…";
  const label =
    state.kind === "holding" ? `Keep holding · ${percent}%` : state.kind === "busy" ? busyLabel : `Hold to ${verb}`;
  const aria =
    state.kind === "holding"
      ? `Keep holding to ${verb} ${name}, ${percent}%`
      : state.kind === "busy"
        ? `${busyLabel.slice(0, -1)} ${name}`
        : state.kind === "blocked"
          ? `Hold to ${verb} ${name}. Not available: ${state.why}`
          : `Hold to ${verb} ${name}`;
  const busy = state.kind === "busy";
  return el(
    "button",
    {
      class: `oc-stop${busy ? " oc-stop--stopping" : ""}${options.large ? " oc-stop--lg" : ""}`,
      attrs: {
        type: "button",
        "aria-label": aria,
        "aria-busy": busy ? "true" : null,
        "data-state": state.kind,
        "data-queue-action": action,
        title: state.kind === "blocked" ? state.why : null,
        disabled: busy || state.kind === "blocked",
      },
    },
    ring,
    label,
  );
}

/**
 * The pause a source is under, in an alarm card's block: why, who set it and
 * since when. Resume sits under it, so a pause someone set for a reason is
 * never cleared blind. `now` makes the age.
 */
export function pauseBlock(pause: NonNullable<Pause>, options: { now: number; density?: Density }): HTMLElement {
  const by = pause.by === null ? null : `@${pause.by}`;
  const what =
    pause.reason === "spend" ? "Paused for spend" : pause.reason === "usage_limit" ? "Paused at the usage limit" : `Paused by ${by ?? "the operator"}`;
  const until = pause.until === null ? "until resumed" : `until ${clock(pause.until)}`;
  const block = card("blocked", options.density ?? "compact", {
    head: [tag("PAUSED", "caution"), kindLabel(pause.reason === "operator" ? "by the operator" : pause.reason.replace("_", " ")), ageLabel(pause.since, options.now)],
    title: [pause.note ?? what],
    meta: [dot([pause.note === null ? null : what, `since ${clock(pause.since)}`, until])],
    actions: [],
  });
  block.setAttribute("data-part", "pause-block");
  return block;
}

// ---- API-equivalent label --------------------------------------------------

let hintIds = 0;

/**
 * A caption that says what its dollars mean: the text, with the one-line
 * explanation (`API_EQUIVALENT_NOTE`) in an `oc-hover` card on hover and on
 * keyboard focus. It's an `oc-tokenwrap`, so `wireHoverCards` opens the card on hover
 * and focus, and lifts it clear of a scrolling panel; on hover devices the CSS shows it too.
 * `edge: "right"` lines the card's right edge up with the caption's.
 */
export function apiEquivalentCap(text: string, options: { edge?: "left" | "right" } = {}): HTMLElement {
  const id = `oc-hint-${++hintIds}`;
  const edge = options.edge ?? "left";
  const cap = el("span", { class: "oc-cap oc-hint", attrs: { tabindex: 0, "aria-describedby": id } }, text);
  style(cap, { cursor: "help", "border-bottom": "1px dotted var(--text-3)" });
  const card = el("div", { class: "oc-hover", attrs: { role: "tooltip", id, "data-edge": edge } }, el("div", { class: "oc-hover__foot" }, API_EQUIVALENT_NOTE));
  style(card, edge === "left" ? { left: "0" } : { left: "auto", right: "0" });
  return el("span", { class: "oc-tokenwrap", attrs: { "data-part": "api-equivalent" } }, cap, card);
}

// ---- Subscription ----------------------------------------------------------

/**
 * The spend panel's Subscription block: a source paused for a usage limit with
 * its countdown, then the last limit hit today (window, when, resets at), or
 * "No usage limits hit today".
 */
export function subscriptionBlock(view: SubscriptionView): HTMLElement {
  const lines: HTMLElement[] = [];
  for (const p of view.paused) {
    const who = p.source ? `${p.source} ` : "";
    lines.push(
      el(
        "span",
        { class: "oc-alarm__meta", attrs: { "data-part": "usage-pause" } },
        `▲ ${who}paused at the usage limit · `,
        el("b", { attrs: { "data-part": "usage-countdown" } }, p.countdown),
      ),
    );
  }
  if (view.lastHit !== null) {
    const h = view.lastHit;
    lines.push(
      el(
        "span",
        { class: "oc-alarm__meta", attrs: { "data-part": "usage-last-hit" } },
        `Last hit: ${h.window} limit at `,
        el("b", {}, h.hitText),
        h.resetsText === null ? "" : " · resets ",
        h.resetsText === null ? null : el("b", {}, h.resetsText),
      ),
    );
  } else if (view.paused.length === 0) {
    lines.push(el("span", { class: "oc-alarm__meta", attrs: { "data-part": "usage-none" } }, "No usage limits hit today"));
  }
  const block = el("div", { class: "oc-panel", attrs: { "data-part": "subscription" } }, el("span", { class: "oc-cap" }, "SUBSCRIPTION"), ...lines);
  style(block, { padding: "14px", display: "flex", "flex-direction": "column", gap: "10px" });
  return block;
}

// ---- Use by source ---------------------------------------------------------

/** Segment hues, in turn. Status colors stay out: red and amber mean something else here. */
const SHARE_HUES = ["running", "approval", "waiting", "stopped", "text-2", "text-3"] as const;

/**
 * Each source's share of today's use as one stacked bar and a legend. The
 * legend carries the names and percentages, so the hues don't have to.
 * Null without shares: the feed hasn't got them yet, or nothing was used.
 */
export function useBySource(segments: ShareSegment[]): HTMLElement | null {
  if (segments.length === 0) return null;
  const bar = el("div", { attrs: { role: "img", "aria-label": `Use by source: ${segments.map((s) => `${s.source} ${s.percent}%`).join(", ")}`, "data-part": "share-bar" } });
  style(bar, { display: "flex", gap: "2px", height: "14px", "border-radius": "3px", overflow: "hidden", background: "var(--dial-track)" });
  const legend = el("ul", { attrs: { "data-part": "share-legend" } });
  style(legend, { margin: "0", padding: "0", "list-style": "none", display: "flex", "flex-direction": "column", gap: "4px" });
  segments.forEach((seg, i) => {
    const hue = `var(--${SHARE_HUES[i % SHARE_HUES.length]})`;
    const piece = el("div", { attrs: { "data-source": seg.source } });
    style(piece, { flex: `${seg.share} 1 0`, background: hue, "min-width": "2px" });
    append(bar, piece);
    const swatch = el("span", { attrs: { "aria-hidden": "true" } });
    style(swatch, { width: "8px", height: "8px", "border-radius": "2px", background: hue, "flex-shrink": "0" });
    const row = el("li", { attrs: { "data-source": seg.source } }, swatch, el("span", { class: "oc-alarm__meta" }, seg.source), el("span", { class: "oc-alarm__meta" }, `${seg.percent}%`));
    style(row, { display: "flex", "align-items": "center", gap: "8px" });
    style(row.children[2] as HTMLElement, { "margin-left": "auto" });
    append(legend, row);
  });
  const block = el("div", { class: "oc-panel", attrs: { "data-part": "use-by-source" } }, el("span", { class: "oc-cap" }, "USE BY SOURCE TODAY"), bar, legend);
  style(block, { padding: "14px", display: "flex", "flex-direction": "column", gap: "10px" });
  return block;
}
