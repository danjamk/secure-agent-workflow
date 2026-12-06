/**
 * The history page (plan C-6): the same scope chips as the cockpit, a 7, 30 or 90-day
 * range, and six tiles with a 14-day shape. It is `history.html`, next to the cockpit's
 * `index.html`, so every URL stays relative to the page.
 *
 * The scope, a repo within it and the range are in the query (`?scope=<key>&repo=<repo>&days=30`,
 * the cockpit's History links), so a reload or a shared link lands on the same view. The page reads, and never changes anything.
 * Text goes in as text nodes and styles through the CSSOM, as the rest of the console.
 */
import { ApiError, getFactory, getHistory, getRuns, getWaiting, type Fetch, type History } from "./api.js";
import { key as keyButton } from "./components.js";
import { bootReady, el, svg, type Child } from "./dom.js";
import { RANGES, SHAPE_DAYS, daysToFetch, historySearch, historyView, parseHistorySearch, type HistoryRoute, type HistoryView, type Range, type Tile } from "./history-model.js";
import { repoLabel } from "./components.js";
import { ALL, chipFor, scopeChips, type ScopeChip } from "./scope.js";

function css<T extends HTMLElement | SVGElement>(node: T, props: Record<string, string>): T {
  for (const [name, value] of Object.entries(props)) node.style.setProperty(name, value);
  return node;
}

// ---- The shape under a tile -------------------------------------------------

export const SHAPE_WIDTH = 220;
export const SHAPE_HEIGHT = 48;
const PAD = 3;

/** The tile's color: runs are the console's running blue, the rest its merged white. */
const COLOR: Record<Tile["key"], string> = {
  merged: "var(--merged)",
  runs: "var(--running)",
  startToMerge: "var(--approval)",
  waiting: "var(--blocked)",
  firstPass: "var(--merged)",
  spendPerMerge: "var(--text-2)",
};

/** x for the i-th of `n` days, from edge to edge. */
const xAt = (i: number, n: number) => PAD + (n === 1 ? (SHAPE_WIDTH - 2 * PAD) / 2 : (i * (SHAPE_WIDTH - 2 * PAD)) / (n - 1));

/**
 * The 14-day shape: bars for runs, else a line that breaks where a day has no value. Each
 * day has a `<title>` for hover, and the whole is one image to a screen reader.
 */
export function shape(tile: Tile): SVGElement {
  const values = tile.points.map((p) => p.value);
  const max = Math.max(1e-9, ...values.map((v) => v ?? 0));
  const y = (v: number) => SHAPE_HEIGHT - PAD - (v / max) * (SHAPE_HEIGHT - 2 * PAD);
  const root = svg("svg", {
    viewBox: `0 0 ${SHAPE_WIDTH} ${SHAPE_HEIGHT}`,
    width: "100%",
    height: SHAPE_HEIGHT,
    preserveAspectRatio: "none",
    role: "img",
    "aria-label": `${tile.label}, last ${SHAPE_DAYS} days: ${tile.points.map((p) => p.text).join("; ")}`,
    "data-part": "shape",
    "data-shape": tile.shape,
  });
  css(root, { display: "block", overflow: "visible" });
  const base = svg("line", { x1: PAD, x2: SHAPE_WIDTH - PAD, y1: SHAPE_HEIGHT - PAD, y2: SHAPE_HEIGHT - PAD });
  css(base, { stroke: "var(--seam)", "stroke-width": "1" });
  root.appendChild(base);

  const n = tile.points.length;
  const slot = (SHAPE_WIDTH - 2 * PAD) / Math.max(1, n);
  tile.points.forEach((p, i) => {
    const title = svg("title");
    title.textContent = p.text;
    if (tile.shape === "bars") {
      const v = p.value ?? 0;
      const height = Math.max(v > 0 ? 2 : 0, SHAPE_HEIGHT - PAD - y(v));
      const bar = svg("rect", { x: PAD + i * slot + slot * 0.15, y: SHAPE_HEIGHT - PAD - height, width: slot * 0.7, height, "data-day": p.day, "data-value": v }, title);
      css(bar, { fill: COLOR[tile.key] });
      root.appendChild(bar);
    }
  });

  if (tile.shape === "line") {
    // One path per run of days that have a value; a lone day is a dot.
    let run: Array<[number, number]> = [];
    const flush = () => {
      if (run.length > 1) {
        const d = run.map(([x, yy], i) => `${i === 0 ? "M" : "L"}${x.toFixed(1)} ${yy.toFixed(1)}`).join(" ");
        const path = svg("path", { d, fill: "none", "data-part": "line" });
        css(path, { stroke: COLOR[tile.key], "stroke-width": "1.5", "stroke-linejoin": "round", "vector-effect": "non-scaling-stroke" });
        root.appendChild(path);
      }
      run = [];
    };
    tile.points.forEach((p, i) => {
      if (p.value === null) return flush();
      run.push([xAt(i, n), y(p.value)]);
      const next = tile.points[i + 1];
      if (next === undefined || next.value === null) flush();
    });
    tile.points.forEach((p, i) => {
      if (p.value === null) return;
      const title = svg("title");
      title.textContent = p.text;
      const dot = svg("circle", { cx: xAt(i, n), cy: y(p.value), r: 2, "data-day": p.day, "data-value": p.value }, title);
      css(dot, { fill: COLOR[tile.key] });
      root.appendChild(dot);
    });
  }
  return root;
}

// ---- A tile ---------------------------------------------------------------

export function tileView(tile: Tile): HTMLElement {
  const label = el("span", { class: "oc-cap" }, tile.label);
  const headline = css(el("span", { attrs: { "data-part": "headline" } }, tile.headline), {
    "font-family": "var(--font-mono)",
    "font-size": tile.available ? "26px" : "16px",
    "font-weight": "500",
    color: tile.available ? "var(--text-1)" : "var(--text-3)",
  });
  const detail = tile.detail === null ? null : css(el("span", { attrs: { "data-part": "detail" } }, tile.detail), { "font-size": "12px", color: "var(--text-3)", "overflow-wrap": "anywhere" });
  const children: Child[] = [label, headline, detail];
  if (tile.available) children.push(shape(tile), axis());
  return css(el("div", { class: "oc-panel", attrs: { "data-part": "tile", "data-tile": tile.key, "data-available": String(tile.available), role: "group", "aria-label": tile.label } }, ...children), {
    display: "flex",
    "flex-direction": "column",
    gap: "6px",
    padding: "14px",
    "min-width": "0",
  });
}

function axis(): HTMLElement {
  return css(el("div", { attrs: { "data-part": "shape-axis" } }, el("span", {}, `${SHAPE_DAYS} days ago`), el("span", {}, "today")), {
    display: "flex",
    "justify-content": "space-between",
    "font-family": "var(--font-mono)",
    "font-size": "11px",
    color: "var(--text-3)",
  });
}

// ---- The page -------------------------------------------------------------

/** What the page is waiting on or has: a load in flight, a feed with no history, a failure, or the data. */
export type HistoryState =
  | { kind: "loading" }
  | { kind: "none" } // 404: this feed keeps no history
  | { kind: "error" }
  | { kind: "ready"; history: History };

export type HistoryProps = { chips: ScopeChip[]; scope: string | null; repo?: string | null; range: Range; state: HistoryState; now: number };

/** One chip-sized choice: filled when chosen, outlined otherwise. */
function choice(label: string, attrs: Record<string, string>, chosen: boolean): HTMLElement {
  const button = keyButton(label);
  button.classList.add("oc-key--chip");
  if (!chosen) button.classList.add("oc-key--out");
  button.setAttribute("aria-pressed", String(chosen));
  for (const [name, value] of Object.entries(attrs)) button.setAttribute(name, value);
  return button;
}

function group(name: string, ...children: HTMLElement[]): HTMLElement {
  return css(el("div", { attrs: { role: "group", "aria-label": name, "data-part": name.toLowerCase() } }, ...children), { display: "flex", "flex-wrap": "wrap", gap: "8px" });
}

function message(text: string, part: string, ...extra: Child[]): HTMLElement {
  return css(el("p", { class: "oc-alarm__meta", attrs: { "data-part": part } }, text, ...extra), { margin: "0", padding: "8px 0", color: "var(--text-2)" });
}

export function renderHistory(props: HistoryProps): HTMLElement {
  const { chips, range, state } = props;
  const picked = chipFor(chips, props.scope);
  // A repo row on the cockpit narrows the chip to that repo; clearing it goes back to the chip.
  const repo = props.repo ?? null;
  const chip: ScopeChip = repo === null ? picked : { key: picked.key, label: repoLabel(repo), repos: [repo] };
  const back = css(el("a", { class: "oc-key oc-key--out oc-key--chip", attrs: { href: ".", "data-part": "back" } }, "← Cockpit"), { "margin-left": "auto" });
  const name = css(el("span", {}, "History"), { "font-size": "20px", "font-weight": "600", "letter-spacing": "-.4px" });
  const head = css(el("header", { class: "oc-header" }, name, back), {
    display: "flex",
    "align-items": "center",
    gap: "8px 16px",
    padding: "16px 28px",
    "border-bottom": "1px solid var(--seam)",
  });

  const controls: HTMLElement[] = [];
  if (chips.length > 1) {
    controls.push(group("Scope", ...chips.map((c) => choice(c.label, { "data-scope": c.key }, repo === null && c.key === picked.key))));
  }
  if (repo !== null) {
    controls.push(group("Repo", choice(`${repoLabel(repo)} ✕`, { "data-repo-clear": "", "aria-label": `Showing ${repoLabel(repo)} only. Show all of ${picked.label}` }, true)));
  }
  controls.push(group("Range", ...RANGES.map((r) => choice(`${r} days`, { "data-range": String(r) }, r === range))));
  const bar = css(el("div", { attrs: { "data-part": "controls" } }, ...controls), { display: "flex", "flex-wrap": "wrap", gap: "12px 24px", "align-items": "center" });

  const body: Child[] = [];
  let view: HistoryView | null = null;
  if (state.kind === "loading") body.push(message("Loading history…", "loading"));
  else if (state.kind === "none") body.push(message("This feed keeps no history.", "none"));
  else if (state.kind === "error") {
    const retry = keyButton("Try again");
    retry.classList.add("oc-key--chip");
    retry.setAttribute("data-part", "retry");
    body.push(message("Couldn't load the history. ", "error", retry));
  } else {
    view = historyView(state.history, chip, range, props.now);
    if (view.note !== null) body.push(message(view.note, "note"));
    if (view.empty) body.push(message("No runs in this scope and range.", "empty"));
    const grid = css(el("div", { attrs: { "data-part": "tiles" } }, ...view.tiles.map(tileView)), {
      display: "grid",
      "grid-template-columns": "repeat(auto-fit, minmax(240px, 1fr))",
      gap: "16px",
    });
    body.push(grid);
  }

  const content = css(el("main", { attrs: { "data-part": "history-body" } }, bar, ...body), {
    flex: "1",
    padding: "20px 28px",
    display: "flex",
    "flex-direction": "column",
    gap: "16px",
  });
  return css(el("div", { class: "oc-page", attrs: { "data-page": "history" } }, head, content), {
    "min-height": "100vh",
    "box-sizing": "border-box",
    background: "linear-gradient(180deg, var(--chassis-top), var(--chassis-bottom) 22%)",
    color: "var(--text-1)",
    "font-family": "var(--font-sans)",
    display: "flex",
    "flex-direction": "column",
  });
}

// ---- The shell ------------------------------------------------------------

export type HistoryOptions = {
  root: HTMLElement;
  fetch?: Fetch;
  /** The clock; tests pass a fake one. */
  now?: () => number;
  /** The page's location; tests pass their own, which then takes the new query in place of the History API. */
  location?: { search: string };
};

export type HistoryApp = {
  /** Fetches the feeds now and renders. */
  refresh(): Promise<void>;
  stop(): void;
};

export function startHistory(options: HistoryOptions): HistoryApp {
  const { root } = options;
  const now = options.now ?? (() => Date.now());
  const fetchFn = options.fetch;
  const where = options.location ?? window.location;

  let chips: ScopeChip[] = [{ key: ALL, label: "All", repos: null }];
  let state: HistoryState = { kind: "loading" };
  /** How many days the latest fetch asked for: a longer range than that needs another fetch. */
  let requested = 0;
  let stopped = false;
  /** Bumped by each fetch, so a slow answer never overwrites a newer one. */
  let generation = 0;

  const route = () => parseHistorySearch(where.search);

  function render(): void {
    if (stopped) return;
    const focused = (document.activeElement as HTMLElement | null)?.getAttribute?.("data-scope");
    const focusedRange = (document.activeElement as HTMLElement | null)?.getAttribute?.("data-range");
    const focusedRetry = (document.activeElement as HTMLElement | null)?.getAttribute?.("data-part") === "retry";
    const { scope, repo, range } = route();
    root.replaceChildren(renderHistory({ chips, scope, repo, range, state, now: now() }));
    const again =
      focused !== null && focused !== undefined
        ? root.querySelector<HTMLElement>(`[data-scope="${CSS.escape(focused)}"]`)
        : focusedRange !== null && focusedRange !== undefined
          ? root.querySelector<HTMLElement>(`[data-range="${CSS.escape(focusedRange)}"]`)
          : focusedRetry
            ? root.querySelector<HTMLElement>('[data-part="retry"]')
            : null;
    again?.focus();
  }

  async function load(): Promise<void> {
    const mine = ++generation;
    const days = daysToFetch(route().range);
    requested = days;
    // The chips come from the cockpit's three routes. Without them (a feed that has only
    // history, say) the page still works for "All".
    const [feeds, history] = await Promise.allSettled([
      Promise.all([getWaiting(fetchFn), getRuns(undefined, fetchFn), getFactory(fetchFn)]),
      getHistory(days, fetchFn),
    ]);
    if (stopped || mine !== generation) return;
    if (feeds.status === "fulfilled") chips = scopeChips(...feeds.value);
    if (history.status === "fulfilled") {
      state = { kind: "ready", history: history.value };
    } else {
      const status = history.reason instanceof ApiError ? history.reason.status : null;
      state = status === 404 ? { kind: "none" } : { kind: "error" };
    }
    render();
  }

  function onClick(event: Event): void {
    const target = event.target instanceof Element ? event.target : null;
    if (target === null) return;
    const scope = target.closest<HTMLElement>("[data-scope]");
    const range = target.closest<HTMLElement>("[data-range]");
    if (scope !== null) {
      const next = scope.getAttribute("data-scope");
      go({ scope: next === ALL ? null : next, range: route().range });
    } else if (range !== null) {
      go({ ...route(), range: Number(range.getAttribute("data-range")) as Range });
    } else if (target.closest("[data-repo-clear]") !== null) {
      go({ scope: route().scope, range: route().range });
    } else if (target.closest('[data-part="retry"]') !== null) {
      state = { kind: "loading" };
      render();
      void load();
    }
  }

  /** Moves to a route: the History API (so Back works) on the page, the injected location in tests. */
  function go(next: Partial<HistoryRoute>): void {
    const search = historySearch(next);
    if (options.location) options.location.search = search;
    else window.history.pushState(null, "", `${window.location.pathname}${search}`);
    onRoute();
  }

  /** The query changed: draw the new scope or range, and fetch when it needs more days than the latest fetch asked for,
   * whether that fetch has answered or not. */
  function onRoute(): void {
    if (stopped) return;
    if (requested < daysToFetch(route().range)) {
      state = { kind: "loading" };
      render();
      void load();
      return;
    }
    render();
  }

  root.addEventListener("click", onClick);
  window.addEventListener("popstate", onRoute);
  render();
  bootReady();
  void load();

  return {
    refresh: load,
    stop() {
      stopped = true;
      root.removeEventListener("click", onClick);
      window.removeEventListener("popstate", onRoute);
    },
  };
}
