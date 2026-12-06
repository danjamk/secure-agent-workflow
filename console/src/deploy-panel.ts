/// <reference lib="dom" />
/**
 * The Deploy panel (plan C-7, `console/design/components/DeployPanel.md`): one
 * row per component with the running and ready builds and its state, a
 * press-and-hold Deploy key on each ready row, Update all in the header, and
 * the deployer's steps while a row deploys.
 *
 * It draws what `factory.deploy` says and what the hold and the request have
 * done on this page (`DeployView`). It sends nothing: `deploy.ts` does. A feed
 * without `deploy` has no panel, and `available` false leaves versions and
 * states only. Commands are never shown here.
 */
import type { Deploy, DeployComponent, DeployState } from "./api.js";
import { ago, sha } from "./cards.js";
import type { ScopeChip } from "./scope.js";
import { append, el, svg, type Child } from "./dom.js";
import { clock } from "./view.js";

/** The fragment a DEPLOY card's reference links to (`waiting.ts`). */
export const DEPLOY_ID = "deploy";

/** What the hold, the request and the batch have done to one key. */
export type HoldState =
  | { kind: "idle" }
  | { kind: "holding"; progress: number }
  /** The hold completed and the request is sent or accepted. */
  | { kind: "busy" }
  /** Update all will deploy this row after the one before it. */
  | { kind: "queued" }
  | { kind: "blocked"; why: string };

/** What the panel reads from the deploy controller. It never changes anything. */
export type DeployView = {
  /** The key's hold: a component's key, or `ALL_KEY` for Update all. */
  hold(key: string): HoldState;
  /** The error from a rejected request, until the next hold or until the component changes. */
  error(key: string): string | null;
  /** Why Update all stopped, or null. */
  stopped(): string | null;
};

/** Update all's key. Not a component's: the deployer's keys are names. */
export const ALL_KEY = "*";

/** The panel with no hold and no request: what the feed alone shows. */
export const feedDeploys: DeployView = {
  hold: () => ({ kind: "idle" }),
  error: () => null,
  stopped: () => null,
};

/** The page's own state for the panel. */
export type DeployUi = { view: DeployView; /** The operator opened a panel that would collapse. */ open: boolean };

export const feedDeployUi: DeployUi = { view: feedDeploys, open: false };

/** A just-finished deploy keeps its note on a `current` row this long. */
export const NOTE_MS = 10 * 60_000;

/** The steps, in order (devbox#95). */
export const STEPS = ["fetching", "checks verified", "installing", "waiting for runs", "restarting", "healthy"] as const;

const SEP = /^[\s:·\-–—(]+/;

/**
 * Which step the deployer is at and what it adds: "waiting for runs: kit #244 · 18m" is
 * step 3 with "kit #244 · 18m". A name the console doesn't know is shown as it came, as
 * the only step. Null without a step.
 */
export function stepOf(step: string | null): { index: number; detail: string | null } | { index: -1; detail: string } | null {
  if (step === null || step.trim() === "") return null;
  const text = step.trim().replace(/[_]+/g, " ");
  const lower = text.toLowerCase();
  const index = STEPS.findIndex((name) => lower === name || lower.startsWith(name) && /^[\s:·\-–—(]/.test(lower.slice(name.length)));
  if (index < 0) return { index: -1, detail: text };
  const rest = text.slice(STEPS[index]!.length).replace(SEP, "").replace(/\)$/, "").trim();
  return { index, detail: rest === "" ? null : rest };
}

const WORDS: Record<DeployState, string> = { current: "current", ready: "ready", deploying: "deploying", rolled_back: "rolled back", failed: "failed" };
const CLASSES: Record<DeployState, string> = {
  current: "oc-dstate--current",
  ready: "oc-dstate--ready",
  deploying: "oc-dstate--deploying",
  rolled_back: "oc-dstate--rolledback",
  failed: "oc-dstate--failed",
};

const at = (c: DeployComponent): number | null => (c.at === null || Number.isNaN(Date.parse(c.at)) ? null : Date.parse(c.at));

/** "1m 12s", "18s". */
export function elapsedText(from: number, now: number): string {
  const total = Math.max(0, Math.floor((now - from) / 1000));
  const m = Math.floor(total / 60);
  return m > 0 ? `${m}m ${total % 60}s` : `${total}s`;
}

/** A `current` row that finished a deploy lately keeps its note. */
const recent = (c: DeployComponent, now: number): boolean => {
  const when = at(c);
  return c.state === "current" && when !== null && now - when <= NOTE_MS && (c.note !== null || c.by !== null);
};

/** Whether a row needs the operator's eye: the panel opens itself for it. */
export const needsAttention = (c: DeployComponent, now: number): boolean => c.state !== "current" || recent(c, now);

const dim = (text: string) => el("span", { class: "oc-sha oc-sha--dim" }, text);
const version = (v: string | null, dimmed = false) => (v === null ? dim("—") : el("span", { class: dimmed ? "oc-sha oc-sha--dim" : "oc-sha" }, sha(v) ?? "—"));

/** The line under the name when the Running and Ready columns are hidden. */
export function subline(c: DeployComponent, now: number): string {
  const when = at(c);
  const run = sha(c.running);
  const ready = sha(c.ready);
  const change = run !== null && ready !== null && run !== ready ? `${run} → ${ready}` : (run ?? ready ?? "no build");
  if (c.state === "ready") return when === null ? change : `${change} · checks passed ${ago(when, now)}`;
  if (c.state === "rolled_back") return when === null ? `${change} · rolled back` : `${run ?? change} · rolled back ${clock(when)}`;
  if (c.state === "current" && when !== null) return `${change} · deployed ${clock(when)}`;
  if (c.state === "failed") return `${change} · checks not verified`;
  return change;
}

/** The Ready column's words after the version. */
function readyText(c: DeployComponent, now: number): string {
  const when = at(c);
  if (c.state === "ready") return when === null ? "" : ` checks passed ${ago(when, now)}`;
  if (c.state === "deploying") return `${when === null ? "" : ` started ${clock(when)}`}${c.by === null ? "" : ` by @${c.by.replace(/^@/, "")}`}`;
  if (c.state === "rolled_back") return when === null ? " rolled back" : ` rolled back ${clock(when)}`;
  if (c.state === "failed") return " checks not verified";
  return "";
}

// ---- The hold key ----------------------------------------------------------

const CIRCUMFERENCE = 50.3;

/** A primary key that fills as it's held (Stop's mechanics, never Stop's red). */
export function holdButton(key: string, name: string, state: HoldState): HTMLButtonElement {
  const all = key === ALL_KEY;
  const progress = state.kind === "holding" ? Math.min(1, Math.max(0, state.progress)) : state.kind === "busy" ? 1 : 0;
  const percent = Math.round(progress * 100);
  const verb = all ? "update all" : "deploy";
  const label =
    state.kind === "holding" ? `Keep holding · ${percent}%` : state.kind === "busy" ? (all ? "Updating…" : "Deploying…") : state.kind === "queued" ? "Queued" : `Hold to ${verb}`;
  const subject = all ? "all ready components" : name;
  const aria =
    state.kind === "holding"
      ? `Keep holding to ${verb} ${all ? "" : `${name}, `}${percent}%`.replace("  ", " ")
      : state.kind === "busy"
        ? `${all ? "Updating" : "Deploying"} ${subject}`
        : state.kind === "queued"
          ? `${name} is queued for Update all`
          : state.kind === "blocked"
            ? `Hold to ${verb} ${subject}. Not available: ${state.why}`
            : `Hold to ${verb} ${subject}`;
  const ring = svg(
    "svg",
    { class: "oc-hold__ring", viewBox: "0 0 20 20", "aria-hidden": "true" },
    svg("circle", { class: "track", cx: 10, cy: 10, r: 8 }),
    svg("circle", { class: "fill", cx: 10, cy: 10, r: 8, "stroke-dasharray": CIRCUMFERENCE, "stroke-dashoffset": Math.round(CIRCUMFERENCE * (1 - progress) * 10) / 10 }),
  );
  const button = el(
    "button",
    {
      class: "oc-key oc-key--primary oc-key--sm oc-hold",
      attrs: {
        type: "button",
        "aria-label": aria,
        "aria-busy": state.kind === "busy" ? "true" : null,
        "data-state": state.kind,
        "data-deploy-hold": key,
        "data-deploy-name": name,
        title: state.kind === "blocked" ? state.why : null,
        disabled: state.kind === "busy" || state.kind === "queued" || state.kind === "blocked",
      },
    },
    ring,
    label,
  );
  // A long press on a phone must not select the label or open a menu.
  for (const [prop, value] of [["user-select", "none"], ["-webkit-user-select", "none"], ["-webkit-touch-callout", "none"]] as const) {
    button.style.setProperty(prop, value);
  }
  return button;
}

// ---- Rows ------------------------------------------------------------------

function stepsRow(c: DeployComponent): HTMLElement {
  const now = stepOf(c.step);
  const row = el("div", { class: "oc-steps", attrs: { "aria-live": "polite", "data-part": "deploy-steps", "data-deploy-steps": c.key } });
  if (now !== null && now.index < 0) {
    // A step the console doesn't know: say it as it came.
    row.style.setProperty("grid-template-columns", "1fr");
    append(row, el("span", { class: "oc-step oc-step--now", attrs: { "data-step": "now" } }, now.detail));
    return row;
  }
  STEPS.forEach((name, i) => {
    const state = now === null ? "later" : i < now.index ? "done" : i === now.index ? "now" : "later";
    const cls = state === "done" ? " oc-step--done" : state === "now" ? " oc-step--now" : "";
    const detail = state === "now" && now?.detail ? el("small", {}, now.detail) : null;
    append(row, el("span", { class: `oc-step${cls}`, attrs: { "data-step": state, "aria-current": state === "now" ? "step" : null } }, name, detail && " ", detail));
  });
  return row;
}

/** The note under a row: an error, or the end state's words. Null when there is nothing to say. */
function noteOf(c: DeployComponent, error: string | null, now: number): { text: string; error: boolean } | null {
  if (error !== null) return { text: error, error: true };
  const note = c.note === null || c.note.trim() === "" ? null : c.note.trim();
  if (c.state === "rolled_back") {
    const to = sha(c.running);
    return { text: `${to === null ? "Rolled back" : `Rolled back to ${to}`}.${note === null ? "" : ` ${note}`}`, error: false };
  }
  if (c.state === "failed") return note === null ? null : { text: note, error: false };
  if (recent(c, now)) {
    const when = at(c);
    const head = `Deployed ${sha(c.running) ?? ""}${when === null ? "" : ` at ${clock(when)}`}.`.replace(/ +/g, " ").replace(" .", ".");
    return { text: `${head}${note === null ? "" : ` ${note}`}`, error: false };
  }
  return null;
}

function row(c: DeployComponent, o: { now: number; available: boolean; lost: boolean; view: DeployView }): HTMLElement[] {
  const { now, view } = o;
  const hold = view.hold(c.key);
  // Asked for, and the feed hasn't caught up: the row already reads as deploying.
  const shown: DeployState = hold.kind === "busy" && c.state === "ready" ? "deploying" : c.state;
  const nameCell = el(
    "span",
    { class: "oc-deploy__td oc-deploy__td--name", attrs: { "data-deploy-row": c.key, "data-state": shown } },
    c.label,
    el("span", { class: "oc-deploy__sub" }, subline(c, now)),
  );
  const running = el("span", { class: "oc-deploy__td oc-deploy__c-running" }, version(c.running));
  const ready = el(
    "span",
    { class: "oc-deploy__td oc-deploy__c-ready" },
    version(c.ready, c.state !== "ready" && c.state !== "deploying"),
    readyText(c, now),
  );
  const state = el("span", { class: "oc-deploy__td" }, el("span", { class: `oc-dstate ${CLASSES[shown]}`, attrs: { "data-part": "deploy-state", "data-deploy-state": c.key } }, WORDS[shown]));

  let control: Child = null;
  if (c.state === "ready" && o.available) {
    control = holdButton(c.key, c.label, o.lost && hold.kind === "idle" ? { kind: "blocked", why: "The feed is lost, so the build shown may be out of date." } : hold);
  } else if (c.state === "deploying") {
    const when = at(c);
    control = el("span", { class: "oc-ver", attrs: { "data-part": "deploy-elapsed" } }, when === null ? "" : elapsedText(when, now));
  }
  const end = el("span", { class: "oc-deploy__td oc-deploy__td--end" }, control);

  const rows: HTMLElement[] = [nameCell, running, ready, state, end];
  if (c.state === "deploying") rows.push(stepsRow(c));
  const note = noteOf(c, view.error(c.key), now);
  if (note !== null) {
    rows.push(
      el("div", { class: "oc-deploy__note", attrs: { "data-deploy-note": c.key, role: note.error ? "alert" : null } }, note.text),
    );
  }
  return rows;
}

// ---- Scope -----------------------------------------------------------------

/**
 * The components the chosen chip covers. A component is tied to a source, and a chip to
 * repos, so a source is in scope when any of its items in `seen` is. A component with no
 * source, or whose source has no items on the page to tell, stays: hiding it would hide a
 * deploy the operator may need.
 */
export function deployInScope(deploy: Deploy, chip: ScopeChip, seen: Array<{ source?: string | undefined; repo: string }>): Deploy {
  if (chip.repos === null) return deploy;
  const repos = new Set(chip.repos);
  const known = new Map<string, boolean>();
  for (const item of seen) {
    if (item.source === undefined) continue;
    known.set(item.source, (known.get(item.source) ?? false) || repos.has(item.repo));
  }
  return { ...deploy, components: deploy.components.filter((c) => c.source === null || known.get(c.source) !== false) };
}

// ---- The panel -------------------------------------------------------------

export type DeployPanelOptions = {
  now: number;
  ui: DeployUi;
  /** The feed is lost: the keys wait. */
  lost?: boolean;
};

/** The panel, or null when the feed has none or the scope leaves nothing. */
export function deployPanel(deploy: Deploy | undefined, options: DeployPanelOptions): HTMLElement | null {
  if (deploy === undefined || deploy.components.length === 0) return null;
  const { now, ui } = options;
  const lost = options.lost === true;
  const comps = deploy.components;
  const attention = comps.some((c) => needsAttention(c, now)) || comps.some((c) => ui.view.error(c.key) !== null) || ui.view.stopped() !== null;
  const open = attention || ui.open;
  const readyRows = comps.filter((c) => c.state === "ready");
  const panel = el("section", { class: "oc-panel oc-deploy", attrs: { id: DEPLOY_ID, "aria-labelledby": "deploy-h", "data-part": "deploy-panel", "data-open": open ? "true" : "false" } });

  const parts: Child[] = [];
  if (!attention) {
    // Every row current: the summary is a count and the way to open it.
    parts.push(`${comps.length} ${comps.length === 1 ? "component" : "components"} current`);
  } else {
    const deploying = comps.filter((c) => c.state === "deploying").length;
    const words = [deploying > 0 ? `${deploying} deploying` : null, readyRows.length > 0 ? `${readyRows.length} ready` : null].filter((w) => w !== null);
    parts.push(words.join(" · "));
  }
  const end = el("span", { class: "oc-sect__end" }, ...parts);
  end.style.setProperty("display", "flex");
  end.style.setProperty("align-items", "center");
  end.style.setProperty("gap", "12px");
  if (!attention) {
    const toggle = el("button", { class: "oc-link", attrs: { type: "button", "data-deploy-toggle": open ? "hide" : "show", "aria-expanded": open ? "true" : "false", "aria-controls": "deploy-body" } }, open ? "Hide" : "Show");
    toggle.style.setProperty("font-size", "12px");
    toggle.style.setProperty("min-height", "0");
    toggle.style.setProperty("background", "none");
    toggle.style.setProperty("border", "0");
    toggle.style.setProperty("cursor", "pointer");
    toggle.style.setProperty("padding", "0");
    append(end, " · ", toggle);
  } else if (!deploy.available) {
    append(end, " · deploy from the host: ", el("span", { class: "oc-mono" }, "dx deploy"));
  } else if (readyRows.length > 0 || ui.view.hold(ALL_KEY).kind === "busy") {
    const hold = ui.view.hold(ALL_KEY);
    append(end, holdButton(ALL_KEY, "all ready components", lost && hold.kind === "idle" ? { kind: "blocked", why: "The feed is lost, so the builds shown may be out of date." } : hold));
  }
  const head = el("div", { class: "oc-sect" }, el("span", { class: "oc-cap", attrs: { id: "deploy-h" } }, "DEPLOYS"), end);
  if (!open) head.style.setProperty("margin", "0");
  panel.appendChild(head);

  const stopped = ui.view.stopped();
  if (stopped !== null) panel.appendChild(el("p", { class: "oc-deploy__note", attrs: { role: "alert", "data-part": "deploy-stopped" } }, stopped));
  if (!open) {
    panel.style.setProperty("padding-top", "12px");
    panel.style.setProperty("padding-bottom", "12px");
    return panel;
  }

  const table = el("div", { class: "oc-deploy__table", attrs: { id: "deploy-body" } });
  append(
    table,
    el("span", { class: "oc-deploy__th" }, "Component"),
    el("span", { class: "oc-deploy__th oc-deploy__c-running" }, "Running"),
    el("span", { class: "oc-deploy__th oc-deploy__c-ready" }, "Ready"),
    el("span", { class: "oc-deploy__th" }, "State"),
    el("span", { class: "oc-deploy__th" }),
  );
  for (const c of comps) append(table, ...row(c, { now, available: deploy.available, lost, view: ui.view }));
  panel.appendChild(table);
  return panel;
}
