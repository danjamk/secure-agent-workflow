/// <reference lib="dom" />
/**
 * Pause and Resume, wired (W1-9, ADR-013): Stop's press-and-hold, one POST to
 * `api/pause` or `api/resume`, and a poll of `api/factory` until the source's
 * `pause` changes. Same timings as Stop (`HOLD_MS`, `PAINT_MS`, `POLL_MS`), and
 * the same rules, because these are writes too:
 *
 * - Nothing is sent until the hold completes. Releasing, leaving the button,
 *   losing focus or hiding the page before it does cancels it.
 * - One request per hold, per source. While one is sent or accepted, no other
 *   hold starts on that source.
 * - A rejected request shows its error and changes nothing: the source keeps
 *   the pause state the feed gave it. Nothing is assumed from a request, only
 *   from `factory.pause`.
 * - Resume only while the source's pause is the operator's and its feed is
 *   fresh (`queueAction`). Pause never waits on the feed.
 *
 * The page re-renders from data, so the hold's state lives here, outside the
 * DOM. Events are delegated from the root, which survives every re-render.
 */
import { feedChecks, type CheckView } from "./check.js";
import { ApiError, getFactory, setQueue, type Factory, type Fetch } from "./api.js";
import { queueControl, type QueueControlState, type QueueKind } from "./components.js";
import { el } from "./dom.js";
import { HOLD_MS, PAINT_MS, POLL_MS } from "./stop.js";
import { pauseOf, pauseText, queueAction, type QueuePanel } from "./view.js";

/** How many polls to wait for the feed to show an accepted request: two minutes. */
export const MAX_POLLS = 60;

/** The reason sent with each request; the feed's front door adds who. */
export const REASONS: Record<QueueKind, string> = {
  pause: "Paused from the console",
  resume: "Resumed from the console",
};

type Local =
  | { kind: "holding"; action: QueueKind; ticks: number; input: "pointer" | "key" }
  /** The hold completed and the POST is in flight. */
  | { kind: "sending"; action: QueueKind; before: string }
  /** The server accepted it: waiting for `pause` to change. */
  | { kind: "pending"; action: QueueKind; before: string; polls: number }
  /** The POST failed, or the feed never showed the change: nothing changed. `seen` is the pause then, so a change from elsewhere clears the error. */
  | { kind: "failed"; action: QueueKind; message: string; seen: string }
  /** The feed showed the change. `seen` is the pause then. */
  | { kind: "done"; action: QueueKind; seen: string };

/** One source's key. A single-source feed has no source: "". */
export const queueKey = (source: string | null): string => source ?? "";

/** What the renderers read. It never changes anything. */
export type QueueView = {
  /** The panel's one control in the state the hold, the request and the feed put it in, or null when none is offered. */
  control(panel: QueuePanel, lost: boolean, options?: { large?: boolean }): HTMLButtonElement | null;
  /** The request is sent or accepted, and `pause` hasn't changed yet. */
  pending(panel: QueuePanel): QueueKind | null;
  /** The error from a failed request, until the next hold. */
  error(panel: QueuePanel): string | null;
  /** "Pausing…", "Resuming…", or what the feed showed after the change; null when there is nothing to add. */
  status(panel: QueuePanel): string | null;
  /** Check now: the panel's button, or null without `controls.check`. */
  check: CheckView;
  /** The header's Refresh key; null when the page offers none (the feed alone). */
  refresh: () => HTMLButtonElement | null;
};

/** The source's pause as text, to see it change; null when a combined feed has no such source. */
const signature = (factory: Factory, source: string | null): string | null =>
  factory.sources !== null && !factory.sources.some((s) => s.source === source) ? null : JSON.stringify(pauseOf(factory, source));

function failure(action: QueueKind, error: unknown): string {
  const what = action === "pause" ? "Pause" : "Resume";
  const left = action === "pause" ? "It is still running." : "It is still paused.";
  if (error instanceof ApiError) {
    if (error.kind === "network") return `${what} failed: no answer from the server. ${left}`;
    if (error.status === 403) return `${what} failed: not allowed (403). ${left}`;
    if (error.status === 404) return `${what} failed: this feed has no such route (404). ${left}`;
    if (error.status !== null) return `${what} failed: the server answered ${error.status}. ${left}`;
  }
  return `${what} failed. ${left}`;
}

function viewOf(locals: ReadonlyMap<string, Local>): QueueView {
  const localOf = (panel: QueuePanel) => locals.get(queueKey(panel.source));
  const name = (panel: QueuePanel) => panel.source ?? "the queue";
  return {
    check: feedChecks,
    refresh: () => null,
    control(panel, lost, options = {}) {
      const local = localOf(panel);
      const offered = queueAction(panel, lost);
      const action = local?.kind === "sending" || local?.kind === "pending" || local?.kind === "holding" ? local.action : offered.kind;
      if (action === null) return null;
      let state: QueueControlState = { kind: "idle" };
      if (local?.kind === "holding") state = { kind: "holding", progress: Math.min(1, (local.ticks * PAINT_MS) / HOLD_MS) };
      else if (local?.kind === "sending" || local?.kind === "pending") state = { kind: "busy" };
      else if (offered.blocked !== null) state = { kind: "blocked", why: offered.blocked };
      const button = queueControl(action, name(panel), state, options);
      button.setAttribute("data-queue-source", queueKey(panel.source));
      // A long press on a phone must not select the label or open a menu.
      for (const [prop, value] of [["user-select", "none"], ["-webkit-user-select", "none"], ["-webkit-touch-callout", "none"]] as const) {
        button.style.setProperty(prop, value);
      }
      return button;
    },
    pending(panel) {
      const local = localOf(panel);
      return local?.kind === "sending" || local?.kind === "pending" ? local.action : null;
    },
    error(panel) {
      const local = localOf(panel);
      return local?.kind === "failed" ? local.message : null;
    },
    status(panel) {
      const local = localOf(panel);
      if (local?.kind === "sending" || local?.kind === "pending") return local.action === "pause" ? "Pausing…" : "Resuming…";
      if (local?.kind === "done") return panel.pause === null ? "resumed" : pauseText(panel.pause);
      return null;
    },
  };
}

/** The view with no hold and no request: what the feed alone shows. */
export const feedQueues: QueueView = viewOf(new Map());

export type QueueOptions = {
  root: HTMLElement;
  fetch?: Fetch | undefined;
  /** The source's panel as the page last knew it. */
  find(source: string | null): QueuePanel | undefined;
  /** Whether the page's own feed is lost. */
  lost(): boolean;
  /** The poll read this factory: adopt it. */
  adopt(factory: Factory): void;
  /** Something the page draws changed: render again. */
  changed(): void;
};

export type QueueController = {
  view: QueueView;
  /** A hold is under way. The page defers its own renders until it ends. */
  holding(): boolean;
  /** The page has a new factory: end any request whose source's `pause` changed. */
  reconcile(): void;
  /** The live region that announces each state. */
  live: HTMLElement;
  destroy(): void;
};

/** Hides the live region from sight but not from screen readers. */
const HIDDEN = {
  position: "absolute",
  width: "1px",
  height: "1px",
  margin: "-1px",
  padding: "0",
  overflow: "hidden",
  clip: "rect(0 0 0 0)",
  "white-space": "nowrap",
  border: "0",
} as const;

const SELECTOR = "button[data-queue-action]";

export function createQueueController(options: QueueOptions): QueueController {
  const { root } = options;
  const locals = new Map<string, Local>();
  const polls = new Map<string, ReturnType<typeof setTimeout>>();
  const view = viewOf(locals);
  let hold: {
    key: string;
    source: string | null;
    action: QueueKind;
    /** What the source had before the hold: an earlier error stays until a new outcome replaces it. */
    before: Local | undefined;
    ticks: ReturnType<typeof setInterval>;
    done: ReturnType<typeof setTimeout>;
  } | null = null;
  let destroyed = false;

  const live = el("div", { attrs: { role: "status", "aria-live": "polite", "aria-atomic": "true", "data-part": "queue-live" } });
  for (const [name, value] of Object.entries(HIDDEN)) live.style.setProperty(name, value);
  // Outside the root, so a render never replaces it and each change is announced.
  root.parentNode?.appendChild(live);
  const announce = (message: string) => {
    live.textContent = message;
  };

  const buttons = () => [...root.querySelectorAll<HTMLButtonElement>(SELECTOR)];
  const sourceOf = (button: Element): string | null => {
    const source = button.getAttribute("data-queue-source");
    return source === null || source === "" ? null : source;
  };
  const actionOf = (button: Element): QueueKind | null => {
    const action = button.getAttribute("data-queue-action");
    return action === "pause" || action === "resume" ? action : null;
  };
  const nameOf = (source: string | null) => source ?? "the queue";

  /** Whether `action` may start or finish a hold on `source` now. */
  function allowed(source: string | null, action: QueueKind): QueuePanel | null {
    const panel = options.find(source);
    if (!panel) return null;
    const offered = queueAction(panel, options.lost());
    return offered.kind === action && offered.blocked === null ? panel : null;
  }

  /** Redraws one source's button in place, so a hold never rebuilds the page under the operator's finger. */
  function paint(panel: QueuePanel): void {
    const key = queueKey(panel.source);
    for (const button of buttons()) {
      if (queueKey(sourceOf(button)) !== key) continue;
      const next = view.control(panel, options.lost(), { large: button.classList.contains("oc-stop--lg") });
      if (next === null) continue;
      button.className = next.className;
      for (const name of ["aria-label", "aria-busy", "data-state", "data-queue-action", "title", "disabled"]) {
        const value = next.getAttribute(name);
        if (value === null) button.removeAttribute(name);
        else button.setAttribute(name, value);
      }
      button.replaceChildren(...next.childNodes);
    }
  }

  function endHold(): void {
    if (!hold) return;
    clearInterval(hold.ticks);
    clearTimeout(hold.done);
    hold = null;
  }

  function begin(button: Element, input: "pointer" | "key"): void {
    if (hold !== null || destroyed) return;
    const action = actionOf(button);
    if (action === null) return;
    const source = sourceOf(button);
    const panel = allowed(source, action);
    if (!panel) return;
    const key = queueKey(source);
    const local = locals.get(key);
    // One request per source: nothing starts while one is sent or accepted.
    if (local !== undefined && local.kind !== "failed" && local.kind !== "done") return;

    locals.set(key, { kind: "holding", action, ticks: 0, input });
    const ticks = setInterval(() => {
      const current = locals.get(key);
      if (current?.kind !== "holding") return;
      current.ticks++;
      const latest = options.find(source);
      if (latest) paint(latest);
    }, PAINT_MS);
    const done = setTimeout(() => complete(source, action), HOLD_MS);
    hold = { key, source, action, before: local, ticks, done };
    announce(`Keep holding to ${action} ${nameOf(source)}`);
    paint(panel);
  }

  /** Releasing early: the ring empties and nothing is sent. */
  function cancel(input?: "pointer" | "key"): void {
    if (!hold) return;
    const local = locals.get(hold.key);
    if (input !== undefined && local?.kind === "holding" && local.input !== input) return;
    const { key, source, action, before } = hold;
    endHold();
    if (before === undefined) locals.delete(key);
    else locals.set(key, before);
    announce(`${action === "pause" ? "Pause" : "Resume"} cancelled. Nothing changed on ${nameOf(source)}`);
    options.changed();
  }

  function complete(source: string | null, action: QueueKind): void {
    endHold();
    const key = queueKey(source);
    // A refresh during the hold may have changed the pause or the feed: the same checks as `begin`.
    const panel = allowed(source, action);
    if (!panel) {
      locals.delete(key);
      options.changed();
      return;
    }
    locals.set(key, { kind: "sending", action, before: JSON.stringify(panel.pause) });
    announce(`${action === "pause" ? "Pausing" : "Resuming"} ${nameOf(source)}`);
    options.changed();
    void send(source, action);
  }

  async function send(source: string | null, action: QueueKind): Promise<void> {
    const key = queueKey(source);
    try {
      await setQueue(action, { source, reason: REASONS[action] }, options.fetch);
    } catch (error) {
      // A 202 whose body can't be read was still accepted: wait for the feed to confirm.
      if (!(error instanceof ApiError && error.status === 202)) {
        // The feed already ended this request while it was out: leave it ended.
        if (destroyed || locals.get(key)?.kind !== "sending") return;
        locals.set(key, { kind: "failed", action, message: failure(action, error), seen: JSON.stringify(options.find(source)?.pause ?? null) });
        announce(`${action === "pause" ? "Pause" : "Resume"} failed for ${nameOf(source)}. Nothing changed`);
        options.changed();
        return;
      }
    }
    const local = locals.get(key);
    if (destroyed || local?.kind !== "sending") return;
    locals.set(key, { kind: "pending", action, before: local.before, polls: 0 });
    options.changed();
    schedule(source);
  }

  function schedule(source: string | null): void {
    polls.set(queueKey(source), setTimeout(() => void poll(source), POLL_MS));
  }

  async function poll(source: string | null): Promise<void> {
    const key = queueKey(source);
    polls.delete(key);
    let factory: Factory | null = null;
    try {
      factory = await getFactory(options.fetch);
    } catch {
      // The feed may be lost. The request keeps asking until MAX_POLLS.
    }
    const local = locals.get(key);
    if (destroyed || local?.kind !== "pending") return;
    if (factory !== null) {
      options.adopt(factory);
      // A source missing from the feed says nothing about its pause.
      const now = signature(factory, source);
      if (now !== null && now !== local.before) return finish(source, local.action);
    }
    const waiting = locals.get(key);
    if (waiting?.kind !== "pending") return;
    waiting.polls++;
    if (waiting.polls >= MAX_POLLS) {
      const what = waiting.action === "pause" ? "Pause" : "Resume";
      locals.set(key, {
        kind: "failed",
        action: waiting.action,
        message: `${what} was accepted, but the feed hasn't shown the change yet. Check the host.`,
        seen: JSON.stringify(options.find(source)?.pause ?? null),
      });
      options.changed();
      return;
    }
    schedule(source);
  }

  /** The feed showed the change: the pause now reads as the request asked. */
  function finish(source: string | null, action: QueueKind): void {
    const key = queueKey(source);
    const timer = polls.get(key);
    if (timer !== undefined) clearTimeout(timer);
    polls.delete(key);
    const pause = options.find(source)?.pause ?? null;
    locals.set(key, { kind: "done", action, seen: JSON.stringify(pause) });
    announce(pause === null ? `${nameOf(source)} resumed` : `${nameOf(source)} ${pauseText(pause)}`);
    options.changed();
  }

  // ---- Events, delegated from the root --------------------------------------

  const queueButton = (target: EventTarget | null): HTMLButtonElement | null =>
    target instanceof Element ? target.closest<HTMLButtonElement>(SELECTOR) : null;
  const isHoldKey = (event: KeyboardEvent) => event.key === " " || event.key === "Enter" || event.key === "Spacebar";

  const onPointerDown = (event: Event) => {
    const button = queueButton(event.target);
    // The primary button, a finger or a pen: not a right click.
    if (!button || (event as PointerEvent).button > 0) return;
    begin(button, "pointer");
  };
  const onPointerOut = (event: Event) => {
    const button = queueButton(event.target);
    const to = (event as PointerEvent).relatedTarget;
    if (button && !(to instanceof Node && button.contains(to))) cancel("pointer");
  };
  const onKeyDown = (event: Event) => {
    const button = queueButton(event.target);
    if (!button || !isHoldKey(event as KeyboardEvent)) return;
    // No synthetic click, and Space doesn't scroll the page.
    event.preventDefault();
    if (!(event as KeyboardEvent).repeat) begin(button, "key");
  };
  const onKeyUp = (event: Event) => {
    if (queueButton(event.target) && isHoldKey(event as KeyboardEvent)) cancel("key");
  };
  const onContextMenu = (event: Event) => {
    if (queueButton(event.target)) event.preventDefault();
  };
  const onRelease = () => cancel("pointer");
  const onBlur = () => cancel();
  const onHidden = () => {
    if (root.ownerDocument.visibilityState === "hidden") cancel();
  };
  const onFocusOut = (event: Event) => {
    if (queueButton(event.target)) cancel("key");
  };

  const doc = root.ownerDocument;
  root.addEventListener("pointerdown", onPointerDown);
  root.addEventListener("pointerout", onPointerOut);
  root.addEventListener("keydown", onKeyDown);
  root.addEventListener("keyup", onKeyUp);
  root.addEventListener("contextmenu", onContextMenu);
  root.addEventListener("focusout", onFocusOut);
  doc.addEventListener("pointerup", onRelease);
  doc.addEventListener("pointercancel", onRelease);
  doc.addEventListener("visibilitychange", onHidden);
  doc.defaultView?.addEventListener("blur", onBlur);

  return {
    view,
    live,
    holding: () => hold !== null,
    reconcile() {
      for (const [key, local] of [...locals]) {
        if (local.kind === "holding" || local.kind === "sending") continue;
        const source = key === "" ? null : key;
        const panel = options.find(source);
        const now = panel === undefined ? null : JSON.stringify(panel.pause);
        if (local.kind === "pending") {
          if (panel === undefined) {
            // The source left the feed: there is nothing left to confirm.
            const timer = polls.get(key);
            if (timer !== undefined) clearTimeout(timer);
            polls.delete(key);
            locals.delete(key);
            options.changed();
          } else if (now !== local.before) finish(source, local.action);
        } else if (panel === undefined || now !== local.seen) {
          // An error or an outcome that no longer describes the source: someone else changed it.
          locals.delete(key);
          options.changed();
        }
      }
    },
    destroy() {
      destroyed = true;
      endHold();
      for (const timer of polls.values()) clearTimeout(timer);
      polls.clear();
      root.removeEventListener("pointerdown", onPointerDown);
      root.removeEventListener("pointerout", onPointerOut);
      root.removeEventListener("keydown", onKeyDown);
      root.removeEventListener("keyup", onKeyUp);
      root.removeEventListener("contextmenu", onContextMenu);
      root.removeEventListener("focusout", onFocusOut);
      doc.removeEventListener("pointerup", onRelease);
      doc.removeEventListener("pointercancel", onRelease);
      doc.removeEventListener("visibilitychange", onHidden);
      doc.defaultView?.removeEventListener("blur", onBlur);
      live.remove();
    },
  };
}
