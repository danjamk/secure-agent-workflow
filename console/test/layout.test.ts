// @vitest-environment happy-dom
// The screen at tablet widths (#164). happy-dom has no layout engine, so the
// shell is booted at each width with a matchMedia that answers the real
// queries, and the boxes come from the grid the page set (`shellBoxes` resolves
// the same tracks the inline grid-template-columns declares).
import { afterEach, describe, expect, it, vi } from "vitest";
import { type Fetch } from "../src/api";
import { columnsAt, PAGER_QUERY, SHELL, shellBoxes, shellTemplate, startApp, WIDE_QUERY } from "../src/app";

const working = import.meta.glob<Record<string, unknown>>("./fixtures/working.json", { eager: true, import: "default" })["./fixtures/working.json"]!;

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

type Box = { left: number; right: number };
const overlap = (a: Box, b: Box) => a.left < b.right - 0.001 && b.left < a.right - 0.001;

/** Every section's box, from the column of the page's grid that holds it. */
function sectionBoxes(root: HTMLElement, width: number): Map<HTMLElement, Box> {
  const page = root.firstElementChild as HTMLElement;
  const columns = page.getAttribute("data-columns") as "three" | "two";
  const grid = page.querySelector<HTMLElement>('[data-part="columns"]')!;
  expect(grid.style.getPropertyValue("grid-template-columns")).toBe(shellTemplate(columns));
  const boxes = shellBoxes(columns, width);
  const where: Record<string, string> =
    columns === "three"
      ? { waiting: "waiting", spend: "spend", now: "runs", next: "runs", runs: "runs" }
      : { waiting: "side", spend: "side", now: "runs", next: "runs", runs: "runs" };
  const out = new Map<HTMLElement, Box>();
  for (const section of page.querySelectorAll<HTMLElement>("[data-section]")) {
    out.set(section, boxes[where[section.getAttribute("data-section")!]!]!);
  }
  return out;
}

// iPad widths in the orientation they occur: 768 and 834 portrait, 1024 both ways
// (portrait on the 12.9", landscape on the 9.7"), 1194 and 1366 landscape.
const CASES: Array<[number, "portrait" | "landscape"]> = [
  [768, "portrait"],
  [834, "portrait"],
  [1024, "portrait"],
  [1024, "landscape"],
  [1194, "landscape"],
  [1366, "landscape"],
];

describe("the control room at tablet widths", () => {
  afterEach(() => {
    vi.useRealTimers();
    document.body.replaceChildren();
  });

  it("asks for three columns from 1280px", () => {
    expect(WIDE_QUERY).toBe("(min-width: 1280px)");
    expect(PAGER_QUERY).toBe("(max-width: 759.98px)");
  });

  for (const [width, orientation] of CASES) {
    it(`gives no two sections the same space at ${width}px ${orientation}`, async () => {
      vi.useFakeTimers({ now: START });
      const { root, app } = await bootAt(width);
      expect(app.layout()).toBe("desktop");
      expect(root.firstElementChild?.getAttribute("data-columns")).toBe(columnsAt(width));
      const boxes = sectionBoxes(root, width);
      expect([...boxes.keys()].map((s) => s.getAttribute("data-section")).sort()).toEqual(["next", "now", "runs", "spend", "waiting"]);
      const entries = [...boxes.entries()];
      for (const [i, [a, boxA]] of entries.entries()) {
        expect(boxA.left, "inside the page on the left").toBeGreaterThanOrEqual(0);
        expect(boxA.right, "inside the page on the right").toBeLessThanOrEqual(width);
        for (const [b, boxB] of entries.slice(i + 1)) {
          // Sections in one column stack, so only the columns can overlap.
          if (boxA === boxB) continue;
          expect(overlap(boxA, boxB), `${a.dataset.section} and ${b.dataset.section}`).toBe(false);
        }
      }
      app.stop();
    });
  }

  it("uses two columns between the pager and 1280px, with Spend under Waiting", async () => {
    vi.useFakeTimers({ now: START });
    const { root, app } = await bootAt(1024);
    const side = root.querySelector('[data-part="side-column"]')!;
    expect([...side.children].map((c) => c.getAttribute("data-section"))).toEqual(["waiting", "spend"]);
    expect(root.querySelector('[data-part="columns"]')?.children).toHaveLength(2);
    expect(side.nextElementSibling?.getAttribute("data-part")).toBe("runs-column");
    app.stop();
  });

  it("keeps the three-column control room from 1280px", async () => {
    vi.useFakeTimers({ now: START });
    const { root, app } = await bootAt(1280);
    const grid = root.querySelector('[data-part="columns"]')!;
    expect([...grid.children].map((c) => c.getAttribute("data-section") ?? c.getAttribute("data-part"))).toEqual(["waiting", "runs-column", "spend"]);
    expect(shellTemplate("three")).toBe("400px minmax(0px, 1fr) 320px");
    app.stop();
  });

  it("shows the pager below 760px, with no columns", async () => {
    vi.useFakeTimers({ now: START });
    const { root, app } = await bootAt(759);
    expect(app.layout()).toBe("pager");
    expect(root.querySelector('[data-part="columns"]')).toBeNull();
    app.stop();
  });

  it("never lets columns overlap or leave the page, from 760px to 1440px", () => {
    for (let width = 760; width <= 1440; width += 2) {
      const columns = columnsAt(width) as "three" | "two";
      const boxes = Object.values(shellBoxes(columns, width)).sort((a, b) => a.left - b.left);
      expect(boxes[0]!.left).toBe(SHELL.pad);
      expect(boxes.at(-1)!.right).toBeLessThanOrEqual(width - SHELL.pad + 0.001);
      for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.left - boxes[i - 1]!.right).toBeGreaterThanOrEqual(SHELL.gap - 0.001);
      // The runs column keeps room for its table to scroll in, not a sliver.
      expect(shellBoxes(columns, width)["runs"]!.right - shellBoxes(columns, width)["runs"]!.left).toBeGreaterThanOrEqual(300);
    }
  });

  it("resolves the two-column shares and the 300px floor", () => {
    expect(shellBoxes("two", 768)).toEqual({ side: { left: 28, right: 328 }, runs: { left: 348, right: 740 } });
    const b = shellBoxes("two", 1194);
    expect(b["side"]!.right - b["side"]!.left).toBeCloseTo((1194 - 56 - 20) * 0.4);
  });

  it("lets the gauge take its column's width", async () => {
    vi.useFakeTimers({ now: START });
    const { root, app } = await bootAt(1024);
    const gauge = root.querySelector<HTMLElement>('[data-section="spend"] .oc-gauge')!;
    expect(gauge.style.getPropertyValue("width")).toBe("auto");
    for (const face of gauge.querySelectorAll<SVGElement>(".oc-gauge__face")) expect(face.getAttribute("width")).toBeNull();
    app.stop();
  });
});
