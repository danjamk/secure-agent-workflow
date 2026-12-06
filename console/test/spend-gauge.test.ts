// @vitest-environment happy-dom
// One spend gauge (issue #203): the cockpit dial is the only one on the page,
// with the forecast line under it and the full gauge on tap.
import { afterEach, describe, expect, it, vi } from "vitest";
import { checkFactory, checkRuns, checkWaiting, type Fetch } from "../src/api";
import { REFRESH_MS, renderDesktop, renderPager, startApp, type Snapshot } from "../src/app";
import { feedState } from "../src/view";

type Json = Record<string, any>;
const raw = import.meta.glob<Json>("./fixtures/*.json", { eager: true, import: "default" });
const START = Date.parse("2026-11-24T14:20:00Z");

const copy = (name: string): Json => JSON.parse(JSON.stringify(raw[`./fixtures/${name}.json`]));
function fixture(name: string, mutate: (data: Json) => void = () => undefined): Snapshot {
  const f = copy(name);
  mutate(f);
  return { waiting: checkWaiting(f.waiting, ""), runs: checkRuns(f.runs, ""), factory: checkFactory(f.factory, "") };
}
const text = (node: Element | null): string => (node?.textContent ?? "").replace(/\s+/g, " ").trim();
const part = (root: Element, name: string) => root.querySelector<HTMLElement>(`[data-part="${name}"]`);
const live = (s: Snapshot) => {
  const now = Date.parse(s.factory.generatedAt) + 5_000;
  return { now, feed: feedState({ now, startedAt: now - 10_000, lastSuccessAt: now, generatedAt: [s.factory.generatedAt] }) };
};

const media = (matches: boolean) => ({ matches, addEventListener: () => undefined });
async function boot(name: string) {
  const data = copy(name);
  const fetch: Fetch = async (url) => {
    const route = url.replace(/^api\//, "").replace(/\?.*$/, "");
    const body = JSON.parse(JSON.stringify(data[route])) as Json;
    body.generatedAt = new Date(Date.now()).toISOString();
    return new Response(JSON.stringify(body), { status: 200 });
  };
  vi.useFakeTimers({ now: START });
  const root = document.createElement("div");
  document.body.appendChild(root);
  const app = startApp({ root, fetch, matchMedia: () => media(false) });
  await vi.advanceTimersByTimeAsync(0);
  return { root, app };
}

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe("one spend gauge: the cockpit dial, with the full gauge on tap", () => {
  it("renders the dial only, with no Phase 1 gauge on the page", () => {
    for (const render of [renderDesktop, renderPager]) {
      const s = fixture("working");
      const { feed, now } = live(s);
      const page = render(s, feed, now);
      expect(page.querySelectorAll('[data-part="spend-dial"]')).toHaveLength(1);
      expect(page.querySelector(".oc-gauge")).toBeNull();
      expect(page.querySelector('[data-section="spend"]')).toBeNull();
    }
  });

  it("shows the forecast line when hourly is present and hides it when it isn't", () => {
    const withHourly = fixture("working");
    const a = live(withHourly);
    expect(text(part(renderDesktop(withHourly, a.feed, a.now), "spend-foot"))).toMatch(/forecast by midnight · /);
    const without = fixture("working", (d) => (d.factory.spend.hourly = null));
    const b = live(without);
    const page = renderDesktop(without, b.feed, b.now);
    expect(text(part(page, "spend-foot"))).not.toContain("forecast");
    expect(part(page, "spend-dial")).not.toBeNull();
  });

  it("opens and closes the full gauge from the keyboard, and keeps it across a refresh", async () => {
    const { root } = await boot("working");
    const toggle = () => root.querySelector<HTMLButtonElement>("button[data-spend-toggle]")!;
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(root.querySelector(".oc-gauge")).toBeNull();
    // A button opens on Enter and Space, which the browser turns into a click.
    toggle().focus();
    toggle().click();
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(root.querySelectorAll(".oc-gauge")).toHaveLength(1);
    expect(root.querySelector(`#${toggle().getAttribute("aria-controls")}`)).not.toBeNull();
    expect(root.querySelectorAll("button[data-spend-toggle]").length).toBeGreaterThan(0);
    expect((document.activeElement as Element).hasAttribute("data-spend-toggle")).toBe(true);
    await vi.advanceTimersByTimeAsync(REFRESH_MS);
    expect(root.querySelector(".oc-gauge")).not.toBeNull();
    root.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(root.querySelector(".oc-gauge")).toBeNull();
    expect((document.activeElement as Element).hasAttribute("data-spend-toggle")).toBe(true);
  });

  it("keeps a toggle on the phone strip, where the dial is hidden", async () => {
    const { root } = await boot("working");
    const strip = root.querySelector<HTMLButtonElement>("button.oc-spend__strip[data-spend-toggle]")!;
    expect(strip).not.toBeNull();
    strip.click();
    expect(root.querySelector(".oc-gauge")).not.toBeNull();
    expect(root.querySelector("button.oc-spend__strip")!.getAttribute("aria-expanded")).toBe("true");
  });

  it("lists each source's spend in the expanded view of a combined feed", async () => {
    const { root } = await boot("combined-two-sources");
    expect(part(root, "spend-by-source")).toBeNull();
    root.querySelector<HTMLButtonElement>("button[data-spend-toggle]")!.click();
    expect(root.querySelectorAll('[data-part="spend-by-source"] li').length).toBeGreaterThanOrEqual(2);
    const s = fixture("combined-two-sources");
    expect(text(part(root, "spend-dial"))).toContain(`$${s.factory.spend.todayUsd.toFixed(2)}`);
  });
});
