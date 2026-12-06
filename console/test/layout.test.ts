// @vitest-environment happy-dom
// The cockpit's card stacks at phone, tablet and desktop widths (C-5). happy-dom
// has no layout engine, so the page is booted at each width with a matchMedia
// that answers the console's own queries; the columns themselves come from the
// stylesheet, whose breakpoints and 44px targets are checked as text.
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Fetch } from "../src/api";
import { columnsAt, PAGER_QUERY, startApp, WIDE_QUERY } from "../src/app";

const working = import.meta.glob<Record<string, unknown>>("./fixtures/working.json", { eager: true, import: "default" })["./fixtures/working.json"]!;
const built = import.meta.glob<string>("../dist/*", { eager: true, query: "?raw", import: "default" });
const css = built["../dist/components.css"]!;
const tokens = built["../dist/tokens.css"]!;

const START = Date.parse("2026-11-24T14:20:00Z");

/** A matchMedia for a viewport `width` px wide: it understands the console's own min-width and max-width queries. */
function matchMediaAt(width: number) {
  return (query: string) => {
    const min = /min-width:\s*([\d.]+)px/.exec(query)?.[1];
    const max = /max-width:\s*([\d.]+)px/.exec(query)?.[1];
    const matches = (min === undefined || width >= Number(min)) && (max === undefined || width <= Number(max));
    return { matches, addEventListener: () => undefined };
  };
}

const feed: Fetch = async (url) => {
  const f = JSON.parse(JSON.stringify(working)) as Record<string, { generatedAt: string }>;
  const body = f[url.replace(/^api\//, "").replace(/\?.*$/, "")];
  if (!body) return new Response("not found", { status: 404 });
  body.generatedAt = new Date(Date.now()).toISOString();
  return new Response(JSON.stringify(body), { status: 200 });
};

async function bootAt(width: number) {
  const root = document.createElement("div");
  document.body.appendChild(root);
  const app = startApp({ root, fetch: feed, matchMedia: matchMediaAt(width) });
  await vi.advanceTimersByTimeAsync(0);
  return { root, app };
}

const cols = (root: Element) => [...root.querySelectorAll<HTMLElement>('[data-part="stacks"] > .oc-stackcol')];
const active = (root: Element) => cols(root).filter((c) => c.hasAttribute("data-active")).map((c) => c.dataset.tab);
const tabs = (root: Element) => [...root.querySelectorAll<HTMLButtonElement>("button[data-tab-select]")];

/** The declarations of the first rule for `selector` inside the `@media` block that starts with `media`. */
function mediaRule(media: string, selector: string): string {
  const start = css.indexOf(`@media ${media}`);
  expect(start, media).toBeGreaterThanOrEqual(0);
  const end = css.indexOf("\n}\n", start);
  const block = css.slice(start, end);
  const at = block.indexOf(`${selector} {`);
  expect(at, `${selector} in ${media}`).toBeGreaterThanOrEqual(0);
  return block.slice(at, block.indexOf("}", at));
}

describe("the breakpoints", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it("asks for tabs under 700px and three columns from 1100px", () => {
    expect(PAGER_QUERY).toBe("(max-width: 699.98px)");
    expect(WIDE_QUERY).toBe("(min-width: 1100px)");
    for (const [width, want] of [[390, "pager"], [699, "pager"], [700, "two"], [720, "two"], [1099, "two"], [1100, "three"], [1440, "three"]] as const) {
      expect(columnsAt(width), `${width}px`).toBe(want);
    }
  });

  it("agrees with the stylesheet: three columns by default, two under 1100px, one tabbed column under 700px", () => {
    expect(css).toMatch(/\.oc-stacks \{[^}]*repeat\(3, minmax\(0, 1fr\)\)/);
    expect(mediaRule("(max-width: 1099px)", ".oc-stacks")).toContain("minmax(0, 1fr) minmax(0, 1fr)");
    expect(mediaRule("(max-width: 1099px)", ".oc-stackcol--waiting")).toContain("grid-row: span 2");
    expect(mediaRule("(max-width: 699px)", ".oc-stacks")).toContain("grid-template-columns: 1fr");
    expect(mediaRule("(max-width: 699px)", ".oc-stackcol")).toContain("display: none");
    expect(mediaRule("(max-width: 699px)", ".oc-stackcol[data-active]")).toContain("display: flex");
    expect(css).toMatch(/\.oc-tabs \{ display: none; \}/);
  });

  it("makes every target 44px under 1100px and on touch, and the tabs 44px", () => {
    expect(tokens).toMatch(/--hit: 44px/);
    const touch = mediaRule("(max-width: 1099px), (pointer: coarse)", ".oc-card__go, .oc-card .oc-stop, .oc-key--sm");
    expect(touch).toContain("height: var(--hit)");
    expect(mediaRule("(max-width: 1099px), (pointer: coarse)", ".oc-repo-row, .oc-link")).toContain("min-height: var(--hit)");
    expect(mediaRule("(max-width: 1099px), (pointer: coarse)", ".oc-scope__chip")).toContain("height: var(--hit)");
    expect(mediaRule("(max-width: 699px)", ".oc-tab")).toContain("height: var(--hit)");
  });
});

describe("the stacks at each width", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  for (const width of [390, 699]) {
    it(`shows tabs with counts at ${width}px, Waiting first and selected`, async () => {
      vi.useFakeTimers({ now: START });
      const { root, app } = await bootAt(width);
      expect(app.layout()).toBe("pager");
      expect(tabs(root).map((t) => t.dataset.tabSelect)).toEqual(["waiting", "running", "recent"]);
      expect(tabs(root).map((t) => t.getAttribute("aria-selected"))).toEqual(["true", "false", "false"]);
      // Counts follow the stacks: the fixture has 3 waiting items and 2 running runs.
      expect(tabs(root).map((t) => t.querySelector(".oc-tab__n")!.textContent)).toEqual(["3", "2", String(cols(root)[2]!.querySelectorAll('[data-part="recent-card"]').length)]);
      // Waiting carries the yellow mark while it's above zero.
      expect(tabs(root)[0]!.querySelector(".oc-tab__n--needs")).not.toBeNull();
      expect(tabs(root)[1]!.querySelector(".oc-tab__n--needs")).toBeNull();
      expect(active(root)).toEqual(["waiting"]);
      for (const t of tabs(root)) expect(t.style.getPropertyValue("min-height")).toBe("44px");
      app.stop();
    });
  }

  it("switches stack on a tap, keeps focus on the tab, and starts on Waiting again on the next visit", async () => {
    vi.useFakeTimers({ now: START });
    const { root, app } = await bootAt(390);
    tabs(root)[1]!.click();
    expect(active(root)).toEqual(["running"]);
    expect(tabs(root).map((t) => t.getAttribute("aria-selected"))).toEqual(["false", "true", "false"]);
    expect(document.activeElement).toBe(tabs(root)[1]);
    tabs(root)[2]!.click();
    expect(active(root)).toEqual(["recent"]);
    // The refresh timer re-renders without losing the tab.
    await vi.advanceTimersByTimeAsync(15_000);
    expect(active(root)).toEqual(["recent"]);
    app.stop();
    document.body.replaceChildren();

    const again = await bootAt(390);
    expect(active(again.root)).toEqual(["waiting"]);
    again.app.stop();
  });

  it("keeps elapsed time at the last fresh update when the feed is lost, and strikes it through", async () => {
    vi.useFakeTimers({ now: START });
    let down = false;
    const flaky: Fetch = (url, init) => (down ? Promise.resolve(new Response("no", { status: 500 })) : feed(url, init));
    const root = document.createElement("div");
    document.body.appendChild(root);
    const app = startApp({ root, fetch: flaky, matchMedia: matchMediaAt(1440) });
    await vi.advanceTimersByTimeAsync(0);
    down = true;
    await vi.advanceTimersByTimeAsync(60_000);
    const before = root.querySelector('[data-tab="running"] [data-part="elapsed"]');
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    const after = root.querySelector('[data-tab="running"] [data-part="elapsed"]');
    expect(after).not.toBeNull();
    {
      expect(after!.classList.contains("oc-stale")).toBe(true);
      expect(after!.textContent).toBe(before!.textContent);
    }
    app.stop();
  });

  it("makes Stop 44px high on the phone", async () => {
    vi.useFakeTimers({ now: START });
    const { root, app } = await bootAt(390);
    tabs(root)[1]!.click();
    const stops = [...root.querySelectorAll<HTMLElement>(".oc-stop")];
    expect(stops.length).toBeGreaterThan(0);
    for (const s of stops) expect(s.style.getPropertyValue("height")).toBe("44px");
    app.stop();
  });

  for (const width of [720, 1099, 1100, 1440]) {
    it(`shows all three stacks at ${width}px, with no tabs`, async () => {
      vi.useFakeTimers({ now: START });
      const { root, app } = await bootAt(width);
      expect(app.layout()).toBe("desktop");
      expect(root.firstElementChild?.getAttribute("data-columns")).toBe(columnsAt(width));
      expect(cols(root).map((c) => c.dataset.tab)).toEqual(["waiting", "running", "recent"]);
      expect(tabs(root)).toHaveLength(0);
      expect(active(root)).toEqual([]);
      app.stop();
    });
  }

  it("keeps the stacks under the band, with the spend detail closed until the dial opens it", async () => {
    vi.useFakeTimers({ now: START });
    for (const width of [390, 720, 1440]) {
      const { root, app } = await bootAt(width);
      const page = root.firstElementChild!;
      const order = [...page.children].map((c) => c.getAttribute("data-part"));
      expect(order.indexOf("cockpit-block"), `${width}px`).toBeLessThan(order.indexOf("floor"));
      const floor = page.querySelector('[data-part="floor"]')!;
      const parts = [...floor.children].map((c) => c.getAttribute("data-part") ?? c.getAttribute("data-section"));
      expect(parts[0]).toBe("stacks-block");
      expect(parts).not.toContain("spend");
      expect(page.querySelector('[data-part="floor"] .oc-gauge')).toBeNull();
      app.stop();
      document.body.replaceChildren();
    }
  });
});
