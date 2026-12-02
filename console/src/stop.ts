/// <reference lib="dom" />
/**
 * Stop, wired (W1-7): the press-and-hold, the one POST to the stop route
 * (ADR-010) and the poll of `api/runs` until the run reads stopped.
 *
 * Stop is the console's only action, so it fails safe:
 *
 * - Nothing is sent until the hold completes. Releasing, leaving the button,
 *   losing focus or hiding the page before 1.5 s cancels it.
 * - One request per hold. A run that is already stopping, or has a request in
 *   flight, can't start another hold.
 * - A failed request shows the error and leaves the row running. The only
 *   failure that isn't shown as one is a 202 whose body can't be read: the
 *   server accepted the stop, so the console waits for the run to read stopped.
 * - Stop never waits on the read routes. While the feed is lost it still
 *   sends, and it says it confirms when the feed returns.
 *
 * The page re-renders from data, so the hold's state lives here, outside the
 * DOM. Events are delegated from the root, which survives every re-render.
 */
import { ApiError, getRuns, stopRun, type Fetch, type Run, type Runs } from "./api.js";
import { stopControl, type StopState } from "./components.js";
import { el } from "./dom.js";
import { utcClock } from "./view.js";

/** How long the operator holds Stop. Design assumption: tune it in testing (Stop.md). */
export const HOLD_MS = 1_500;
/** How often `api/runs` is read while a stop is under way. */
export const POLL_MS = 2_000;
/** How often the ring is redrawn during a hold. */
export const PAINT_MS = 50;

/** What the console knows about a stop that the feed doesn't yet. */
type Local =
  | { kind: "holding"; ticks: number; input: "pointer" | "key" }
  /** The hold completed and the POST is in flight. */
  | { kind: "sending" }
  /** The server accepted it: waiting for the run to read stopped. */
  | { kind: "stopping" }
  /** The POST failed: the run is still running. */
  | { kind: "failed"; message: string };

export const stopKey = (repo: string, issue: number): string => `${repo}#${issue}`;

/** What the renderers read. It never changes anything. */
export type StopView = {
  /** A run's Stop button, in the state the hold, the request and the feed put it in. */
  control(run: Run, options?: { large?: boolean }): HTMLButtonElement;
  /** The state `control` would draw. */
  state(run: Run): StopState;
  /** The error from a failed request, until the next hold. */
  error(run: Run): string | null;
  /** The stop was sent or accepted, and the run doesn't read stopped yet. */
  pending(run: Run): boolean;
};

function viewOf(locals: ReadonlyMap<string, Local>): StopView {
  const localOf = (run: Run) => locals.get(stopKey(run.repo, run.issue.number));
  const state = (run: Run): StopState => {
    const local = localOf(run);
    if (local?.kind === "holding") return { kind: "holding", progress: Math.min(1, (local.ticks * PAINT_MS) / HOLD_MS) };
    if (local?.kind === "sending" || local?.kind === "stopping" || run.stopSteps.length > 0) return { kind: "stopping" };
    return { kind: "idle" };
  };
  return {
    state,
    error(run) {
      const local = localOf(run);
      return local?.kind === "failed" ? local.message : null;
    },
    pending(run) {
      const local = localOf(run);
      return run.state !== "stopped" && (local?.kind === "sending" || local?.kind === "stopping");
    },
    control(run, options = {}) {
      const button = stopControl(run.issue.number, state(run), options);
      button.setAttribute("data-stop-repo", run.repo);
      button.setAttribute("data-stop-issue", String(run.issue.number));
      // A long press on a phone must not select the label or open a menu.
      for (const [name, value] of [["user-select", "none"], ["-webkit-user-select", "none"], ["-webkit-touch-callout", "none"]] as const) {
        button.style.setProperty(name, value);
      }
      return button;
    },
  };
}

/** The view with no hold and no request: what the feed alone shows. */
export const feedStops: StopView = viewOf(new Map());

export type StopOptions = {
  root: HTMLElement;
  fetch?: Fetch | undefined;
  /** The run as the page last knew it. */
  find(repo: string, issue: number): Run | undefined;
  /** Whether this feed has a stop route (`factory.stopAvailable`). */
  available(): boolean;
  /** The poll read these runs: adopt them. */
  adopt(runs: Runs): void;
  /** Something the page draws changed: render again. */
  changed(): void;
};

export type StopController = {
  view: StopView;
  /** A hold is under way. The page defers its own renders until it ends. */
  holding(): boolean;
  /** The page has new runs: end the stop of any run that no longer reads running. */
  reconcile(): void;
  /** The live region that announces each state. */
  live: HTMLElement;
  destroy(): void;
};

function failure(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.kind === "network") return "Stop failed: no answer from the server. The run is still running.";
    if (error.status === 403) return "Stop failed: not allowed (403). The run is still running.";
    if (error.status === 404) return "Stop failed: that run is no longer live (404).";
    if (error.status !== null) return `Stop failed: the server answered ${error.status}. The run is still running.`;
  }
  return "Stop failed. The run is still running.";
}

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

export function createStopController(options: StopOptions): StopController {
  const { root } = options;
  const locals = new Map<string, Local>();
  const polls = new Map<string, ReturnType<typeof setTimeout>>();
  const view = viewOf(locals);
  let hold: {
    key: string;
    repo: string;
    issue: number;
    /** What the run had before the hold: an earlier error stays until a new outcome replaces it. */
    before: Local | undefined;
    ticks: ReturnType<typeof setInterval>;
    done: ReturnType<typeof setTimeout>;
  } | null = null;
  let destroyed = false;

  const live = el("div", { attrs: { role: "status", "aria-live": "polite", "aria-atomic": "true", "data-part": "stop-live" } });
  for (const [name, value] of Object.entries(HIDDEN)) live.style.setProperty(name, value);
  // Outside the root, so a render never replaces it and each change is announced.
  root.parentNode?.appendChild(live);
  const announce = (message: string) => {
    live.textContent = message;
  };

  const buttons = () => [...root.querySelectorAll<HTMLButtonElement>("button.oc-stop")];
  const keyOf = (button: Element): string | null => {
    const repo = button.getAttribute("data-stop-repo");
    const issue = Number(button.getAttribute("data-stop-issue"));
    return repo !== null && Number.isInteger(issue) ? stopKey(repo, issue) : null;
  };

  /** Redraws one run's buttons in place, so a hold never rebuilds the page under the operator's finger. */
  function paint(run: Run): void {
    const key = stopKey(run.repo, run.issue.number);
    for (const button of buttons()) {
      if (keyOf(button) !== key) continue;
      const next = view.control(run, { large: button.classList.contains("oc-stop--lg") });
      button.className = next.className;
      for (const name of ["aria-label", "aria-busy", "data-state", "disabled"]) {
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

  /** A stop that is over: the run reads stopped, or anything but running. */
  function finish(key: string, run: Run | undefined): void {
    const timer = polls.get(key);
    if (timer !== undefined) clearTimeout(timer);
    polls.delete(key);
    locals.delete(key);
    if (run?.state === "stopped") {
      const by = run.stoppedBy === null ? "" : ` by @${run.stoppedBy}`;
      const at = run.stoppedAt === null ? "" : ` at ${utcClock(run.stoppedAt)} UTC`;
      announce(`Run ${run.issue.number} stopped${by}${at}`);
    }
    options.changed();
  }

  function begin(button: Element, input: "pointer" | "key"): void {
    if (hold !== null || destroyed || !options.available()) return;
    const key = keyOf(button);
    const repo = button.getAttribute("data-stop-repo");
    const issue = Number(button.getAttribute("data-stop-issue"));
    if (key === null || repo === null) return;
    const run = options.find(repo, issue);
    if (!run || run.state !== "running" || run.stopSteps.length > 0) return;
    const local = locals.get(key);
    // One request per run: nothing starts while one is sent or accepted.
    if (local !== undefined && local.kind !== "failed") return;

    locals.set(key, { kind: "holding", ticks: 0, input });
    const ticks = setInterval(() => {
      const current = locals.get(key);
      if (current?.kind !== "holding") return;
      current.ticks++;
      paint(run);
    }, PAINT_MS);
    const done = setTimeout(() => complete(key, repo, issue), HOLD_MS);
    hold = { key, repo, issue, before: local, ticks, done };
    announce(`Keep holding to stop run ${issue}`);
    paint(run);
  }

  /** Releasing early: the ring empties and nothing is sent. */
  function cancel(input?: "pointer" | "key"): void {
    if (!hold) return;
    const local = locals.get(hold.key);
    if (input !== undefined && local?.kind === "holding" && local.input !== input) return;
    const { key, issue, before } = hold;
    endHold();
    if (before === undefined) locals.delete(key);
    else locals.set(key, before);
    announce(`Stop cancelled. Run ${issue} is still running`);
    options.changed();
  }

  function complete(key: string, repo: string, issue: number): void {
    endHold();
    const run = options.find(repo, issue);
    // The run ended while it was held: there is nothing left to stop.
    if (!run || run.state !== "running") {
      locals.delete(key);
      options.changed();
      return;
    }
    // A refresh during the hold may have shown the stop already under way, or the
    // route gone: the same checks as `begin`, so one run still gets one request.
    if (run.stopSteps.length > 0 || !options.available()) {
      locals.delete(key);
      options.changed();
      return;
    }
    locals.set(key, { kind: "sending" });
    announce(`Stopping run ${issue}`);
    options.changed();
    void send(key, repo, issue);
  }

  async function send(key: string, repo: string, issue: number): Promise<void> {
    try {
      await stopRun(repo, issue, options.fetch);
    } catch (error) {
      // A 202 whose body can't be read was still accepted: wait for the feed to confirm.
      if (!(error instanceof ApiError && error.status === 202)) {
        // The feed already ended this stop while the request was out: leave it ended.
        if (destroyed || locals.get(key)?.kind !== "sending") return;
        locals.set(key, { kind: "failed", message: failure(error) });
        announce(`Stop failed for run ${issue}. It is still running`);
        options.changed();
        return;
      }
    }
    if (destroyed || locals.get(key)?.kind !== "sending") return;
    locals.set(key, { kind: "stopping" });
    options.changed();
    schedule(key, repo, issue);
  }

  function schedule(key: string, repo: string, issue: number): void {
    polls.set(key, setTimeout(() => void poll(key, repo, issue), POLL_MS));
  }

  async function poll(key: string, repo: string, issue: number): Promise<void> {
    polls.delete(key);
    try {
      const runs = await getRuns(undefined, options.fetch);
      if (destroyed || locals.get(key)?.kind !== "stopping") return;
      options.adopt(runs);
      const run = runs.runs.find((r) => r.repo === repo && r.issue.number === issue);
      if (run?.state !== "running") return finish(key, run);
    } catch {
      // The feed may be lost. Stop keeps asking; the run says "confirms when the feed returns".
      if (destroyed) return;
    }
    if (locals.get(key)?.kind === "stopping") schedule(key, repo, issue);
  }

  // ---- Events, delegated from the root --------------------------------------

  const stopButton = (target: EventTarget | null): HTMLButtonElement | null =>
    target instanceof Element ? target.closest<HTMLButtonElement>("button.oc-stop") : null;
  const isHoldKey = (event: KeyboardEvent) => event.key === " " || event.key === "Enter" || event.key === "Spacebar";

  const onPointerDown = (event: Event) => {
    const button = stopButton(event.target);
    // The primary button, a finger or a pen: not a right click.
    if (!button || (event as PointerEvent).button > 0) return;
    begin(button, "pointer");
  };
  const onPointerOut = (event: Event) => {
    const button = stopButton(event.target);
    const to = (event as PointerEvent).relatedTarget;
    if (button && !(to instanceof Node && button.contains(to))) cancel("pointer");
  };
  const onKeyDown = (event: Event) => {
    const button = stopButton(event.target);
    if (!button || !isHoldKey(event as KeyboardEvent)) return;
    // No synthetic click, and Space doesn't scroll the page.
    event.preventDefault();
    if (!(event as KeyboardEvent).repeat) begin(button, "key");
  };
  const onKeyUp = (event: Event) => {
    if (stopButton(event.target) && isHoldKey(event as KeyboardEvent)) cancel("key");
  };
  const onContextMenu = (event: Event) => {
    if (stopButton(event.target)) event.preventDefault();
  };
  const onRelease = () => cancel("pointer");
  const onBlur = () => cancel();
  const onHidden = () => {
    if (root.ownerDocument.visibilityState === "hidden") cancel();
  };
  const onFocusOut = (event: Event) => {
    if (stopButton(event.target)) cancel("key");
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
        if (local.kind === "holding") continue;
        const [repo, issue] = splitKey(key);
        const run = options.find(repo, issue);
        // Gone from the feed, or no longer running: the stop (or the run) is over.
        if (run === undefined ? local.kind !== "sending" : run.state !== "running") finish(key, run);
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

function splitKey(key: string): [string, number] {
  const at = key.lastIndexOf("#");
  return [key.slice(0, at), Number(key.slice(at + 1))];
}
