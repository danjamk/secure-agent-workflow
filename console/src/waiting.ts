/// <reference lib="dom" />
/**
 * The Phase 2 waiting card (plan C-3, `console/design/components/StackCard.md`,
 * `ActionLabel.md` and `CopyCommand.md`): an action label in its colour, one line
 * of reference and age, one line of context and one primary control on the right.
 *
 * The control is a link out to GitHub (Open PR, Reply, Open issue) or, on a
 * hands-on or deploy item that carries a command, Copy. The commands themselves
 * stay off the card; only a refused copy shows them, so the operator can select
 * them by hand. The console never runs a command (ADR-010) and never approves or
 * merges: every other control here leaves for GitHub.
 *
 * Every Phase 2 field is optional. An item with no `actionKind` gets the action
 * `actionOf` derives, and a hands-on item with no `command` falls back to Open issue.
 * Classes come from `console/design/components.css`; nothing here sets a colour.
 */
import type { ActionKind, WaitingCommand, WaitingItem } from "./api.js";
import { cardReference, titleRow } from "./cards.js";
import { age, parseTierLine, plainReason, usd } from "./components.js";
import { el, githubHref, OUT_ATTRS, type Child } from "./dom.js";
import { actionOf, commandOf } from "./scope.js";

// ---- Action label ------------------------------------------------------------

/** The word and the `components.css` class for each action. The word carries the meaning; colour confirms. */
export const ACTION_LABELS: Record<ActionKind, { word: string; cls: string }> = {
  merge: { word: "MERGE", cls: "oc-act--merge" },
  answer: { word: "ANSWER", cls: "oc-act--answer" },
  hands_on: { word: "HANDS-ON", cls: "oc-act--handson" },
  unstick: { word: "UNSTICK", cls: "oc-act--unstick" },
  deploy: { word: "DEPLOY", cls: "oc-act--deploy" },
  plan: { word: "PLAN", cls: "oc-act--plan" },
};

/** The tinted chip for an action. */
export function actionLabel(kind: ActionKind): HTMLElement {
  const { word, cls } = ACTION_LABELS[kind];
  return el("span", { class: `oc-act ${cls}`, attrs: { "data-part": "action-label" } }, word);
}

// ---- Copy ---------------------------------------------------------------------

/** How long "Copied" stays on the button. */
export const COPIED_MS = 2000;

/** What the Copy button needs of the clipboard. Absent over plain HTTP on some browsers. */
export type ClipboardLike = { writeText(text: string): Promise<void> };

/** Every line, joined with newlines and a trailing newline, with no prompt characters. */
export function copyText(command: WaitingCommand): string {
  return `${command.lines.join("\n")}\n`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "Command on butterfly · 4 lines": the account and how many lines, never the lines. */
export function commandSummary(command: WaitingCommand): string {
  return `Command on ${command.account} · ${plural(command.lines.length, "line", "lines")}`;
}

/** What a screen reader hears after a copy: "Copied 4 lines for butterfly". */
export function copiedAnnouncement(command: WaitingCommand): string {
  return `Copied ${plural(command.lines.length, "line", "lines")} for ${command.account}`;
}

/** Selects everything in a node, for the "Select text" fallback. Nothing to do where selection is missing. */
function selectAll(node: Node): void {
  const selection = typeof window.getSelection === "function" ? window.getSelection() : null;
  if (selection === null) return;
  selection.removeAllRanges();
  const range = document.createRange();
  range.selectNodeContents(node);
  selection.addRange(range);
}

/** A node screen readers read and sighted users don't see. Set through the CSSOM, which the CSP allows. */
function visuallyHidden(node: HTMLElement): HTMLElement {
  for (const [name, value] of Object.entries({
    position: "absolute",
    width: "1px",
    height: "1px",
    overflow: "hidden",
    clip: "rect(0 0 0 0)",
    "white-space": "nowrap",
  })) {
    node.style.setProperty(name, value);
  }
  return node;
}

export type CopyOptions = {
  /** The clipboard to write to; the browser's by default. */
  clipboard?: () => ClipboardLike | undefined;
};

const browserClipboard = (): ClipboardLike | undefined => (typeof navigator === "undefined" ? undefined : navigator.clipboard);

/**
 * The Copy control: a button, a status line for screen readers and, once a copy
 * is refused, a well with the lines. `host` is the card the well goes into.
 *
 * Idle reads "Copy"; a copy reads "Copied" for two seconds; a refused copy (no
 * clipboard, no permission, plain HTTP on iOS) shows the lines and the button
 * reads "Select text", which selects them.
 */
export function copyControl(command: WaitingCommand, host: HTMLElement, options: CopyOptions = {}): HTMLElement[] {
  const button = el("button", { class: "oc-key oc-copy oc-card__go", attrs: { type: "button", "data-part": "copy" } }, "Copy");
  const status = visuallyHidden(el("span", { attrs: { role: "status", "aria-live": "polite", "data-part": "copy-status" } }));
  let well: HTMLElement | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  let pending = false;

  const idle = () => {
    button.classList.remove("oc-copy--done");
    button.textContent = "Copy";
    // Clear the live region so the next copy's identical text is announced again.
    status.textContent = "";
  };
  const done = () => {
    // The lines are showing: the button stays "Select text".
    if (well !== null) return;
    clearTimeout(timer);
    status.textContent = "";
    button.classList.add("oc-copy--done");
    button.textContent = "Copied";
    status.textContent = copiedAnnouncement(command);
    timer = setTimeout(idle, COPIED_MS);
  };
  const refused = () => {
    clearTimeout(timer);
    button.classList.remove("oc-copy--done");
    button.textContent = "Select text";
    if (well === null) {
      well = el("div", { class: "oc-cmd", attrs: { "data-part": "command-lines" } }, command.lines.join("\n"));
      host.appendChild(well);
    }
    selectAll(well);
  };

  button.addEventListener("click", () => {
    // Once the lines are showing, the button only selects them.
    if (well !== null) return selectAll(well);
    // A write is pending: a second click waits for it.
    if (pending) return;
    const clipboard = options.clipboard ?? browserClipboard;
    let written: Promise<void>;
    try {
      const target = clipboard();
      if (target === undefined) return refused();
      written = Promise.resolve(target.writeText(copyText(command)));
    } catch {
      return refused();
    }
    pending = true;
    written
      .then(done, refused)
      .finally(() => {
        pending = false;
      });
  });
  return [button, status];
}

// ---- The card ------------------------------------------------------------------

/** Where a deploy card's reference goes: the Deploy panel (C-7), relative to the page. */
export const DEPLOY_PANEL_HREF = "#deploy";

export type WaitingCardOptions = CopyOptions & {
  now: number;
  /** A deploy card's reference link. Null leaves it as text. Defaults to the Deploy panel. */
  deployHref?: string | null;
};

/** The first of these links that is on GitHub, with its label. */
function firstLink(candidates: Array<[string, string | null | undefined]>): { label: string; href: string } | null {
  for (const [label, url] of candidates) {
    const href = githubHref(url);
    if (href !== null) return { label, href };
  }
  return null;
}

/** The primary control's link: Open PR, Reply or Open issue. Copy replaces it on a card with a command. */
function primaryLink(item: WaitingItem, action: ActionKind): { label: string; href: string } | null {
  const pr: [string, string | undefined] = ["Open PR", item.pr?.url];
  const issue: [string, string] = ["Open issue", item.issue.url];
  switch (action) {
    case "merge":
    case "unstick":
      return firstLink([pr, issue]);
    case "answer": {
      // The question is on the issue's handoff note, not the PR: reply there, else on the issue.
      const reply = (url: string | null | undefined): [string, string | null | undefined] => ["Reply", url];
      return firstLink([reply(item.replyUrl), reply(item.issue.url)]);
    }
    case "hands_on":
    case "deploy":
    case "plan":
      return firstLink([issue]);
  }
}

/** "kit PR #241" or "kit #88": the PR when the item has one and the action is about it, else the issue. */
function reference(item: WaitingItem, action: ActionKind, options: WaitingCardOptions): HTMLElement {
  const aboutPr = item.pr !== null && (action === "merge" || action === "unstick" || action === "answer");
  const what = aboutPr ? `PR #${item.pr!.number}${item.issue.number !== item.pr!.number ? ` · #${item.issue.number}` : ""}` : `#${item.issue.number}`;
  // On a combined feed the source comes first: the same repo may be worked from two hosts.
  const prefix = item.source === undefined ? "" : `${item.source} · `;
  const deploy = action === "deploy" ? (options.deployHref === undefined ? DEPLOY_PANEL_HREF : options.deployHref) : null;
  const href = action === "deploy" ? deploy : githubHref(aboutPr ? item.pr!.url : item.issue.url);
  // The deploy panel is on this page; every other reference leaves for GitHub.
  const attrs = href === null ? {} : action === "deploy" ? {} : OUT_ATTRS;
  return cardReference(prefix, item.repo, what, href, attrs);
}

const dot = (parts: Array<string | null | false | undefined>) => parts.filter(Boolean).join(" · ");

/** Lines of the question shown before "more". */
export const QUESTION_LINES = 2;

/** The question's lines as plain text: Markdown stripped, blank lines dropped. */
function questionLines(question: string | null): string[] {
  return (question ?? "")
    .split(/\r?\n/)
    .map((l) => plainReason(l))
    .filter((l): l is string => l !== null);
}

/**
 * The question as rows, one per line of the note: `.oc-card__l2` is a single clipped
 * line, so each line gets its own row and the rest sit in hidden rows. The toggle
 * goes in the line-3 row, outside any clipped line. The issue title when there is none.
 */
function questionRows(item: WaitingItem): { rows: HTMLElement[]; toggle: HTMLElement | null } {
  const lines = questionLines(item.question);
  if (lines.length === 0) return { rows: [titleRow(item.issue.title)], toggle: null };
  const last = lines.length - 1;
  const rows = lines.map((line, i) => {
    const text = `${i === 0 ? "“" : ""}${line}${i === last ? "”" : ""}`;
    const row = titleRow(text);
    if (i >= QUESTION_LINES) {
      row.dataset.part = "question-more";
      row.hidden = true;
    }
    return row;
  });
  const rest = rows.slice(QUESTION_LINES);
  if (rest.length === 0) return { rows, toggle: null };
  const toggle = el("a", { class: "oc-issue", attrs: { href: "#", role: "button", "data-part": "more", "aria-expanded": "false" } }, "more");
  toggle.addEventListener("click", (event) => {
    event.preventDefault();
    const open = rest[0]!.hidden;
    for (const row of rest) row.hidden = !open;
    toggle.textContent = open ? "less" : "more";
    toggle.setAttribute("aria-expanded", String(open));
  });
  return { rows, toggle };
}

/** A merge card's tier and check counts, on their own line below the title. */
function mergeFacts(item: WaitingItem): string {
  const pr = item.pr;
  const tier = parseTierLine(pr?.tierLine ?? null).tier;
  return dot([tier === null ? null : `tier ${tier}`, pr && pr.checksTotal > 0 ? `${pr.checksPassed}/${pr.checksTotal} checks` : null]);
}

/** Line 2: one line of context for the action. The stylesheet truncates it. */
function context(item: WaitingItem, action: ActionKind, command: WaitingCommand | null): Child[] {
  const title = item.pr?.title ?? item.issue.title;
  switch (action) {
    case "merge": {
      const pr = item.pr;
      const tier = parseTierLine(pr?.tierLine ?? null).tier;
      return [title];
    }
    case "answer":
      return [item.issue.title]; // unused: waitingCard renders the question as rows
    case "hands_on":
    case "deploy":
      return command === null ? [item.issue.title] : [commandSummary(command)];
    case "unstick":
      return [
        dot([
          item.failedCheck ? `${item.failedCheck.name} failed` : null,
          item.runs === null ? null : plural(item.runs, "run", "runs"),
          item.costUsd === null ? null : usd(item.costUsd),
        ]) || title,
      ];
    case "plan":
      return [item.issue.title];
  }
}

/**
 * One waiting item as a short card. The action is the feed's, else derived from
 * the item's kind. A hands-on or deploy item with a command gets Copy; one without
 * (or with no lines) gets Open issue and shows no command.
 */
export function waitingCard(item: WaitingItem, options: WaitingCardOptions): HTMLElement {
  const action = actionOf(item);
  const command = commandOf(item);
  const card = el("article", { class: "oc-card oc-card--waiting", attrs: { "data-part": "waiting-card", "data-action": action } });

  card.appendChild(
    el("div", { class: "oc-card__l1" }, actionLabel(action), reference(item, action, options), el("span", { class: "oc-card__age" }, age(item.since, options.now))),
  );
  let toggle: HTMLElement | null = null;
  if (action === "answer") {
    const q = questionRows(item);
    for (const row of q.rows) card.appendChild(row);
    toggle = q.toggle;
  } else {
    card.appendChild(titleRow(...(context(item, action, command) as Array<Node | string>)));
  }

  const link = primaryLink(item, action);
  const side = el("div", { class: "oc-card__side" });
  if (command !== null) {
    for (const node of copyControl(command, card, options)) side.appendChild(node);
  } else if (link !== null) {
    side.appendChild(el("a", { class: "oc-key oc-key--out oc-card__go", attrs: { href: link.href, ...OUT_ATTRS, "data-part": "primary" } }, link.label));
  }
  card.appendChild(side);
  // An answer's PR stays one click away, but isn't the control: the question isn't there.
  const pr = action === "answer" ? githubHref(item.pr?.url) : null;
  const facts = action === "merge" ? mergeFacts(item) : "";
  if (pr !== null || toggle !== null || facts !== "") {
    const l3 = el("div", { class: "oc-card__l3" });
    if (facts !== "") l3.appendChild(el("span", { attrs: { "data-part": "facts" } }, facts));
    if (toggle !== null) l3.appendChild(toggle);
    if (pr !== null) l3.appendChild(el("a", { class: "oc-issue", attrs: { href: pr, ...OUT_ATTRS, "data-part": "secondary" } }, "Open PR"));
    card.appendChild(l3);
  }
  return card;
}
