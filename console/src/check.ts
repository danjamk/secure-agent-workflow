/// <reference lib="dom" />
/**
 * Check now (ADR-013's routes, diligence-kit #240): one POST to `api/check`,
 * then a poll of `api/factory` until that source's `generatedAt` changes,
 * which is the dispatcher's pass showing in the feed. It is a plain button, not
 * a hold: it changes nothing but timing.
 *
 * - One request per click. While one is sent or waiting, the button is disabled.
 * - A rejected request shows its error and changes nothing.
 * - The "checking" state ends when the source's `generatedAt` changes, or after
 *   `MAX_POLLS` polls without a change (the pass may simply be slow).
 */
import { ApiError, checkNow, getFactory, type Factory, type Fetch } from "./api.js";
import { key } from "./components.js";
import { POLL_MS } from "./stop.js";
import type { QueuePanel } from "./view.js";

/** Polls to wait for the feed to move: 30 seconds at `POLL_MS`. */
export const MAX_POLLS = 15;

type Local =
  | { kind: "sending"; before: string }
  | { kind: "checking"; before: string; polls: number }
  /** Stays until the next click: a later feed doesn't say the request worked. */
  | { kind: "failed"; message: string };

const keyOf = (source: string | null): string => source ?? "";

export type CheckView = {
  /** The panel's Check now button, or null when `controls.check` isn't true. */
  button(panel: QueuePanel): HTMLButtonElement | null;
  /** The error from a rejected request, until the next click. */
  error(panel: QueuePanel): string | null;
  /**
   * The header's Check now: one button for every panel in `panels` (the sources in the chosen
   * scope that offer a check), busy while any of them is. Null with none, so a feed that can't
   * check shows no button.
   */
  scope(panels: QueuePanel[]): HTMLButtonElement | null;
};

function failure(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.kind === "network") return "Check now failed: no answer from the server.";
    if (error.status === 403) return "Check now failed: not allowed (403).";
    if (error.status === 404) return "Check now failed: this feed has no such route (404).";
    if (error.status !== null) return `Check now failed: the server answered ${error.status}.`;
  }
  return "Check now failed.";
}

function viewOf(locals: ReadonlyMap<string, Local>): CheckView {
  return {
    button(panel) {
      if (panel.controls.check !== true) return null;
      const local = locals.get(keyOf(panel.source));
      const busy = local?.kind === "sending" || local?.kind === "checking";
      const name = panel.source ?? "the queue";
      const button = key(busy ? "Checking…" : "Check now", { disabled: busy });
      button.classList.add("oc-key--chip");
      button.setAttribute("data-check-source", keyOf(panel.source));
      button.setAttribute("aria-label", busy ? `Checking ${name} for ready work` : `Check ${name} for ready work now`);
      if (busy) button.setAttribute("aria-busy", "true");
      return button;
    },
    error: (panel) => {
      const local = locals.get(keyOf(panel.source));
      return local?.kind === "failed" ? local.message : null;
    },
    scope(panels) {
      const offered = panels.filter((p) => p.controls.check === true);
      if (offered.length === 0) return null;
      const busy = offered.some((p) => {
        const local = locals.get(keyOf(p.source));
        return local?.kind === "sending" || local?.kind === "checking";
      });
      const button = key(busy ? "Checking…" : "Check now", { disabled: busy });
      button.classList.add("oc-key--chip");
      button.setAttribute("data-part", "check-scope");
      button.setAttribute("data-check-sources", JSON.stringify(offered.map((p) => keyOf(p.source))));
      const names = offered.map((p) => p.source ?? "the queue").join(", ");
      button.setAttribute("aria-label", busy ? `Checking ${names} for ready work` : `Check ${names} for ready work now`);
      if (busy) button.setAttribute("aria-busy", "true");
      return button;
    },
  };
}

/** What the renderers read when no request is out. */
export const feedChecks: CheckView = viewOf(new Map());

export type CheckOptions = {
  root: HTMLElement;
  fetch?: Fetch | undefined;
  find(source: string | null): QueuePanel | undefined;
  /** The poll read this factory: adopt it. */
  adopt(factory: Factory): void;
  /** Something the page draws changed: render again. */
  changed(): void;
};

export type CheckController = {
  view: CheckView;
  /** The page has a new factory: end any request whose source's `generatedAt` moved. */
  reconcile(): void;
  destroy(): void;
};

const SELECTOR = "button[data-check-source]";
const SCOPE_SELECTOR = "button[data-check-sources]";

export function createCheckController(options: CheckOptions): CheckController {
  const { root } = options;
  const locals = new Map<string, Local>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const view = viewOf(locals);
  let destroyed = false;

  const generatedAt = (source: string | null): string | null => options.find(source)?.generatedAt ?? null;

  function end(key: string): void {
    const timer = timers.get(key);
    if (timer !== undefined) clearTimeout(timer);
    timers.delete(key);
    locals.delete(key);
    options.changed();
  }

  async function click(source: string | null): Promise<void> {
    const key = keyOf(source);
    const panel = options.find(source);
    if (destroyed || !panel || panel.controls.check !== true) return;
    const local = locals.get(key);
    // One request per source: nothing starts while one is sent or waiting.
    if (local?.kind === "sending" || local?.kind === "checking") return;
    locals.set(key, { kind: "sending", before: panel.generatedAt });
    options.changed();
    try {
      await checkNow(source, options.fetch);
    } catch (error) {
      if (destroyed || locals.get(key)?.kind !== "sending") return;
      locals.set(key, { kind: "failed", message: failure(error) });
      options.changed();
      return;
    }
    const sent = locals.get(key);
    if (destroyed || sent?.kind !== "sending") return;
    locals.set(key, { kind: "checking", before: sent.before, polls: 0 });
    options.changed();
    schedule(source);
  }

  function schedule(source: string | null): void {
    timers.set(keyOf(source), setTimeout(() => void poll(source), POLL_MS));
  }

  async function poll(source: string | null): Promise<void> {
    const key = keyOf(source);
    timers.delete(key);
    let factory: Factory | null = null;
    try {
      factory = await getFactory(options.fetch);
    } catch {
      // The feed may be lost; keep asking until MAX_POLLS.
    }
    const local = locals.get(key);
    if (destroyed || local?.kind !== "checking") return;
    if (factory !== null) options.adopt(factory);
    // `adopt` may have ended it through `reconcile`.
    const waiting = locals.get(key);
    if (waiting?.kind !== "checking") return;
    waiting.polls++;
    if (waiting.polls >= MAX_POLLS) return end(key);
    schedule(source);
  }

  const onClick = (event: Event) => {
    const target = event.target;
    const button = target instanceof Element ? target.closest<HTMLButtonElement>(SELECTOR) : null;
    if (!button) return;
    const source = button.getAttribute("data-check-source");
    void click(source === null || source === "" ? null : source);
  };
  /** The header's Check now: one request for each source its scope covers. */
  const onScopeClick = (event: Event) => {
    const target = event.target;
    const button = target instanceof Element ? target.closest<HTMLButtonElement>(SCOPE_SELECTOR) : null;
    if (!button) return;
    let sources: unknown;
    try {
      sources = JSON.parse(button.getAttribute("data-check-sources") ?? "[]");
    } catch {
      return;
    }
    if (!Array.isArray(sources)) return;
    for (const source of sources) if (typeof source === "string") void click(source === "" ? null : source);
  };
  root.addEventListener("click", onClick);
  root.addEventListener("click", onScopeClick);

  return {
    view,
    reconcile() {
      for (const [key, local] of [...locals]) {
        if (local.kind === "sending") continue;
        const now = generatedAt(key === "" ? null : key);
        if (now === null || (local.kind === "checking" && now !== local.before)) end(key);
      }
    },
    destroy() {
      destroyed = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      root.removeEventListener("click", onClick);
      root.removeEventListener("click", onScopeClick);
    },
  };
}
