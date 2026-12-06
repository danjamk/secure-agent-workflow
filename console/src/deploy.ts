/// <reference lib="dom" />
/**
 * Deploys, wired (plan C-7, devbox#95): Stop's press-and-hold, one `POST
 * api/deploy {component}` per hold, and a poll of `api/factory` while anything
 * deploys, so the panel shows each step until the state settles. Same timings
 * as Stop (`HOLD_MS`, `PAINT_MS`, `POLL_MS`), and the same rules, because this
 * is a write too:
 *
 * - Nothing is sent until the hold completes. Releasing, leaving the key,
 *   losing focus or hiding the page before it does cancels it.
 * - One request per hold. While one is sent or accepted, no other hold starts,
 *   and nothing starts while Update all is under way.
 * - A rejected request shows its error and changes nothing: the row keeps the
 *   state the feed gave it. Nothing is assumed from a request, only from
 *   `factory.deploy`.
 * - Update all asks for the ready rows one at a time, in table order, each
 *   after the one before has settled. A rollback, a failure or a rejected
 *   request ends it: the rows not yet asked for stay ready.
 * - Keys exist only while `deploy.available` is true.
 *
 * The page re-renders from data, so the hold's state lives here, outside the
 * DOM. Events are delegated from the root, which survives every re-render.
 */
import { ApiError, getFactory, requestDeploy, type DeployComponent, type Factory, type Fetch } from "./api.js";
import { ALL_KEY, holdButton, type DeployView, type HoldState } from "./deploy-panel.js";
import { el } from "./dom.js";
import { HOLD_MS, PAINT_MS, POLL_MS } from "./stop.js";

/** Polls to wait for the feed to show an accepted request: two minutes. */
export const MAX_POLLS = 60;

type Local =
  | { kind: "holding"; ticks: number; input: "pointer" | "key" }
  /** The hold completed and the POST is in flight. */
  | { kind: "sending" }
  /** The server accepted it: waiting for the feed to show the row leave `ready`. */
  | { kind: "pending"; polls: number }
  /** The POST failed, or the feed never showed it. `seen` is the row then, so a change from elsewhere clears the error. */
  | { kind: "failed"; message: string; seen: string };

/** `polls` counts the feed reads since the active row was asked for, so a stuck row can't hold Update all forever. */
type Batch = { queue: string[]; active: string | null; polls: number };

/** The row as text, to see it change. */
const signature = (c: DeployComponent | undefined): string => (c === undefined ? "" : JSON.stringify([c.state, c.running, c.ready, c.at, c.step]));

function failure(label: string, error: unknown): string {
  const tail = "Nothing changed.";
  if (error instanceof ApiError) {
    if (error.kind === "network") return `Deploy of ${label} failed: no answer from the server. ${tail}`;
    if (error.status === 403) return `Deploy of ${label} failed: not allowed (403). ${tail}`;
    if (error.status === 404) return `Deploy of ${label} failed: this feed has no such route (404). ${tail}`;
    if (error.status !== null) return `Deploy of ${label} failed: the server answered ${error.status}. ${tail}`;
  }
  return `Deploy of ${label} failed. ${tail}`;
}

export type DeployOptions = {
  root: HTMLElement;
  fetch?: Fetch | undefined;
  /** Every component as the page last knew them, in table order. The feed's, whatever the scope chip. */
  components(): DeployComponent[];
  /** The components the chosen scope chip shows: what Update all and the keys act on. */
  scoped(): DeployComponent[];
  /** `factory.deploy.available`. */
  available(): boolean;
  /** Whether the page's own feed is lost. */
  lost(): boolean;
  /** The poll read this factory: adopt it. */
  adopt(factory: Factory): void;
  /** Something the page draws changed: render again. */
  changed(): void;
};

export type DeployController = {
  view: DeployView;
  /** A hold is under way. The page defers its own renders until it ends. */
  holding(): boolean;
  /** The page has a new factory: end any request the feed has answered, and ask for the next row. */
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

const SELECTOR = "button[data-deploy-hold]";

export function createDeployController(options: DeployOptions): DeployController {
  const { root } = options;
  const locals = new Map<string, Local>();
  let batch: Batch | null = null;
  let stopped: string | null = null;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let hold: {
    key: string;
    /** What the key had before the hold: an earlier error stays until a new outcome replaces it. */
    before: Local | undefined;
    ticks: ReturnType<typeof setInterval>;
    done: ReturnType<typeof setTimeout>;
  } | null = null;
  let destroyed = false;

  const live = el("div", { attrs: { role: "status", "aria-live": "polite", "aria-atomic": "true", "data-part": "deploy-live" } });
  for (const [name, value] of Object.entries(HIDDEN)) live.style.setProperty(name, value);
  // Outside the root, so a render never replaces it and each change is announced.
  root.parentNode?.appendChild(live);
  const announce = (message: string) => {
    live.textContent = message;
  };

  const find = (key: string) => options.components().find((c) => c.key === key);
  const readyKeys = () => options.scoped().filter((c) => c.state === "ready").map((c) => c.key);
  const labelOf = (key: string) => (key === ALL_KEY ? "all ready components" : (find(key)?.label ?? key));
  const anyBusy = () => [...locals.values()].some((l) => l.kind === "sending" || l.kind === "pending");

  const view: DeployView = {
    hold(key) {
      const local = locals.get(key);
      if (key === ALL_KEY) {
        if (local?.kind === "holding") return { kind: "holding", progress: Math.min(1, (local.ticks * PAINT_MS) / HOLD_MS) };
        return batch !== null ? { kind: "busy" } : { kind: "idle" };
      }
      if (local?.kind === "holding") return { kind: "holding", progress: Math.min(1, (local.ticks * PAINT_MS) / HOLD_MS) };
      if (local?.kind === "sending" || local?.kind === "pending") return { kind: "busy" };
      if (batch !== null) return batch.queue.includes(key) ? { kind: "queued" } : { kind: "idle" };
      return { kind: "idle" };
    },
    error(key) {
      const local = locals.get(key);
      return local?.kind === "failed" ? local.message : null;
    },
    stopped: () => stopped,
  };

  /** Whether `key` may start or finish a hold now. */
  function allowed(key: string): boolean {
    if (!options.available() || options.lost()) return false;
    if (batch !== null || anyBusy()) return false;
    return key === ALL_KEY ? readyKeys().length > 0 : readyKeys().includes(key);
  }

  /** Redraws one key in place, so a hold never rebuilds the page under the operator's finger. */
  function paint(key: string): void {
    for (const button of root.querySelectorAll<HTMLButtonElement>(SELECTOR)) {
      if (button.getAttribute("data-deploy-hold") !== key) continue;
      const next = holdButton(key, button.getAttribute("data-deploy-name") ?? labelOf(key), view.hold(key));
      button.className = next.className;
      for (const name of ["aria-label", "aria-busy", "data-state", "title", "disabled"]) {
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
    const key = button.getAttribute("data-deploy-hold");
    if (key === null || !allowed(key)) return;
    const before = locals.get(key);
    locals.set(key, { kind: "holding", ticks: 0, input });
    const ticks = setInterval(() => {
      const current = locals.get(key);
      if (current?.kind !== "holding") return;
      current.ticks++;
      paint(key);
    }, PAINT_MS);
    const done = setTimeout(() => complete(key), HOLD_MS);
    hold = { key, before, ticks, done };
    announce(`Keep holding to ${key === ALL_KEY ? "update all" : "deploy"} ${labelOf(key)}`);
    paint(key);
  }

  /** Releasing early: the ring empties and nothing is sent. */
  function cancel(input?: "pointer" | "key"): void {
    if (!hold) return;
    const local = locals.get(hold.key);
    if (input !== undefined && local?.kind === "holding" && local.input !== input) return;
    const { key, before } = hold;
    endHold();
    if (before === undefined) locals.delete(key);
    else locals.set(key, before);
    announce(`Deploy cancelled. Nothing changed on ${labelOf(key)}`);
    options.changed();
  }

  function complete(key: string): void {
    const held = hold?.before;
    endHold();
    locals.delete(key);
    // A refresh during the hold may have changed the row or the feed: the same checks as `begin`.
    if (!allowed(key)) {
      if (held !== undefined) locals.set(key, held);
      options.changed();
      return;
    }
    stopped = null;
    if (key === ALL_KEY) {
      batch = { queue: readyKeys(), active: null, polls: 0 };
      announce("Updating all ready components");
      advance();
      return;
    }
    start(key);
  }

  /** Asks for one component. A request that fails ends Update all. */
  function start(key: string): void {
    locals.set(key, { kind: "sending" });
    announce(`Deploying ${labelOf(key)}`);
    options.changed();
    void send(key);
  }

  /** Update all: the next row still ready, or the end. */
  function advance(): void {
    if (batch === null) return;
    let next: string | undefined;
    while ((next = batch.queue.shift()) !== undefined) {
      if (readyKeys().includes(next)) break;
    }
    if (next === undefined) {
      batch = null;
      announce("Update all finished");
      options.changed();
      return;
    }
    batch.active = next;
    batch.polls = 0;
    start(next);
  }

  /** Ends Update all, with the reason on the panel. */
  function endBatch(reason: string): void {
    batch = null;
    stopped = reason;
    announce(reason);
    options.changed();
  }

  async function send(key: string): Promise<void> {
    const label = labelOf(key);
    try {
      await requestDeploy(key, options.fetch);
    } catch (error) {
      if (destroyed || locals.get(key)?.kind !== "sending") return;
      locals.set(key, { kind: "failed", message: failure(label, error), seen: signature(find(key)) });
      announce(`Deploy of ${label} failed. Nothing changed`);
      if (batch !== null) endBatch(`Update all stopped at ${label}. The rows after it were not started.`);
      else options.changed();
      return;
    }
    if (destroyed || locals.get(key)?.kind !== "sending") return;
    locals.set(key, { kind: "pending", polls: 0 });
    options.changed();
    ensurePoll();
  }

  // ---- Following the feed -------------------------------------------------------

  /** Poll while a request waits for the feed, Update all has rows left, or any component deploys. */
  const needsPoll = () => anyBusy() || batch !== null || options.components().some((c) => c.state === "deploying");

  function ensurePoll(): void {
    if (destroyed || pollTimer !== undefined || !needsPoll()) return;
    pollTimer = setTimeout(() => void poll(), POLL_MS);
  }

  async function poll(): Promise<void> {
    pollTimer = undefined;
    let factory: Factory | null = null;
    try {
      factory = await getFactory(options.fetch);
    } catch {
      // The feed may be lost. A request keeps asking until MAX_POLLS.
    }
    if (destroyed) return;
    for (const local of locals.values()) if (local.kind === "pending") local.polls++;
    if (batch !== null) batch.polls++;
    // adopt() reconciles when it has a factory; without one, only the poll count moves.
    if (factory !== null) options.adopt(factory);
    else reconcile();
  }

  function reconcile(): void {
    if (destroyed) return;
    let changed = false;
    for (const [key, local] of [...locals]) {
      if (local.kind === "holding" || local.kind === "sending") continue;
      const comp = find(key);
      if (local.kind === "pending") {
        if (comp === undefined || comp.state !== "ready") {
          // The feed has the row: its state and steps are the truth now.
          locals.delete(key);
          changed = true;
        } else if (local.polls >= MAX_POLLS) {
          locals.set(key, { kind: "failed", message: `Deploy of ${comp.label} was accepted, but the feed hasn't shown it yet. Check the host.`, seen: signature(comp) });
          announce(`Deploy of ${comp.label} was accepted, but the feed hasn't shown it yet`);
          if (batch !== null) endBatch(`Update all stopped at ${comp.label}. The rows after it were not started.`);
          changed = true;
        }
      } else if (signature(comp) !== local.seen) {
        // An error that no longer describes the row: someone else changed it.
        locals.delete(key);
        changed = true;
      }
    }
    if (batch !== null && batch.active !== null && !locals.has(batch.active)) {
      // The row Update all asked for has left the pending state: go on when it has settled.
      const comp = find(batch.active);
      if (comp?.state === "deploying") {
        // Still deploying: wait, but not for ever. The row stays as the feed has it.
        if (batch.polls >= MAX_POLLS) {
          endBatch(`Update all stopped: ${comp.label} is still deploying. The rows after it were not started.`);
          changed = false;
        }
      } else if (comp?.state === "rolled_back" || comp?.state === "failed") {
        endBatch(`Update all stopped: ${comp.label} ${comp.state === "failed" ? "failed" : "rolled back"}. The rows after it were not started.`);
        changed = false;
      } else if (comp !== undefined && comp.state === "ready") {
        endBatch(`Update all stopped: ${comp.label} is still ready. The rows after it were not started.`);
        changed = false;
      } else {
        const before = batch;
        before.active = null;
        advance();
        changed = false;
      }
    }
    if (changed) options.changed();
    ensurePoll();
  }

  // ---- Events, delegated from the root --------------------------------------

  const holdButtonOf = (target: EventTarget | null): HTMLButtonElement | null =>
    target instanceof Element ? target.closest<HTMLButtonElement>(SELECTOR) : null;
  const isHoldKey = (event: KeyboardEvent) => event.key === " " || event.key === "Enter" || event.key === "Spacebar";

  const onPointerDown = (event: Event) => {
    const button = holdButtonOf(event.target);
    // The primary button, a finger or a pen: not a right click.
    if (!button || (event as PointerEvent).button > 0) return;
    begin(button, "pointer");
  };
  const onPointerOut = (event: Event) => {
    const button = holdButtonOf(event.target);
    const to = (event as PointerEvent).relatedTarget;
    if (button && !(to instanceof Node && button.contains(to))) cancel("pointer");
  };
  const onKeyDown = (event: Event) => {
    const button = holdButtonOf(event.target);
    if (!button || !isHoldKey(event as KeyboardEvent)) return;
    // No synthetic click, and Space doesn't scroll the page.
    event.preventDefault();
    if (!(event as KeyboardEvent).repeat) begin(button, "key");
  };
  const onKeyUp = (event: Event) => {
    if (holdButtonOf(event.target) && isHoldKey(event as KeyboardEvent)) cancel("key");
  };
  const onContextMenu = (event: Event) => {
    if (holdButtonOf(event.target)) event.preventDefault();
  };
  const onRelease = () => cancel("pointer");
  const onBlur = () => cancel();
  const onHidden = () => {
    if (root.ownerDocument.visibilityState === "hidden") cancel();
  };
  const onFocusOut = (event: Event) => {
    if (holdButtonOf(event.target)) cancel("key");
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
    reconcile,
    destroy() {
      destroyed = true;
      endHold();
      if (pollTimer !== undefined) clearTimeout(pollTimer);
      pollTimer = undefined;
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
