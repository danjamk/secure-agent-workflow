// @vitest-environment happy-dom
// The spend gauge (W1-4), rendered in happy-dom from the route contract's
// fixtures (W1-1) through W1-2's spend view.
import { describe, expect, it } from "vitest";
import { checkFactory, type Factory } from "../src/api";
import {
  burnLine,
  dialAngle,
  dialFace,
  FACE_KEY,
  forecastChip,
  hourlySpread,
  loadFace,
  PIN,
  runwayFace,
  saveFace,
  spendGauge,
  spendStrip,
  todayPoints,
} from "../src/gauge";
import { spendView, type SpendView } from "../src/view";

type Raw = { factory: unknown };
const raw = import.meta.glob<Raw>("./fixtures/*.json", { eager: true, import: "default" });

function factory(name: string): Factory {
  const f = raw[`./fixtures/${name}.json`];
  if (!f) throw new Error(`no fixture ${name}`);
  return checkFactory(JSON.parse(JSON.stringify(f.factory)), "");
}

function view(name: string, change: (f: Factory) => void = () => {}): SpendView {
  const f = factory(name);
  change(f);
  return spendView(f, Date.parse(f.generatedAt));
}

const working = () => view("working");
const paused = () => view("paused-spend");
const noHourly = () =>
  view("working", (f) => {
    f.spend.hourly = null;
  });

function mount<T extends Node>(node: T): T {
  document.body.replaceChildren(node);
  return node;
}

const text = (root: Element, selector: string) => root.querySelector(selector)?.textContent ?? null;
const attr = (root: Element, selector: string, name: string) => root.querySelector(selector)?.getAttribute(name) ?? null;

/** A needle's rotation, in degrees clockwise from straight up. */
function rotation(face: Element): number {
  const needles = face.querySelectorAll<SVGElement>(".oc-gauge__needle");
  const transform = needles[needles.length - 1]!.style.getPropertyValue("transform");
  const match = /rotate\((-?[\d.]+)deg\)/.exec(transform);
  if (!match) throw new Error(`no rotation in ${transform}`);
  return Number(match[1]);
}

/** In-memory storage, or one that throws on every call. */
function memory(): { items: Map<string, string>; storage: () => Pick<Storage, "getItem" | "setItem"> } {
  const items = new Map<string, string>();
  return {
    items,
    storage: () => ({ getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v) }),
  };
}
const broken = () => ({
  getItem: (): string | null => {
    throw new Error("SecurityError");
  },
  setItem: (): void => {
    throw new Error("QuotaExceededError");
  },
});

describe("dial face", () => {
  it("reads $41.20, the chip and the runway line with the working fixture", () => {
    const gauge = mount(spendGauge(working(), { face: "dial", storage: memory().storage }));
    const dial = gauge.querySelector(".oc-gauge__face--dial")!;
    expect(text(dial, ".oc-gauge__readout")).toBe("$41.20");
    expect(text(dial, ".oc-gauge__chip")).toBe("◇ $103 by 6:00 PM CST");
    expect(text(gauge, ".oc-gauge__pause")).toBe("pauses 1:36 PM CST · 5h 17m");
    expect(dial.textContent).toContain("LIMIT $75");
    expect(dial.getAttribute("aria-label")).toBe("Spend $41.20 of $75 limit; projected $103 by midnight UTC");
  });

  it("points the needle at spend on the 240° scale, as the reference draws it", () => {
    // $41.20 of $75 is 54.9% of the sweep: 78.16° from 3 o'clock, 11.84° right of straight up.
    expect(dialAngle(41.2 / 75)).toBeCloseTo(78.16, 2);
    expect(rotation(dialFace(working()))).toBeCloseTo(11.84, 2);
    expect(dialAngle(0)).toBe(210);
    expect(dialAngle(1)).toBe(-30);
  });

  it("colors the needle and readout by zone", () => {
    const fill = (v: SpendView) => {
      const face = dialFace(v);
      const needles = face.querySelectorAll(".oc-gauge__needle");
      return [needles[needles.length - 1]!.getAttribute("fill"), attr(face, ".oc-gauge__readout", "fill")];
    };
    expect(fill(working())).toEqual(["var(--running)", "var(--running)"]);
    expect(fill(view("working", (f) => void (f.spend.todayUsd = 61)))).toEqual(["var(--blocked)", "var(--blocked)"]);
    expect(fill(paused())).toEqual(["var(--failed)", "var(--failed)"]);
  });

  it("draws the zones from the view model: safe to caution at 80%, caution to the limit", () => {
    const face = dialFace(working());
    // Caution at $60 sits at 18° on the r=90 band: (215.6, 92.19), as in the reference.
    expect(attr(face, ".oc-gauge__zone--safe", "d")).toBe("M52.06 165 A90 90 0 1 1 215.6 92.19");
    expect(attr(face, ".oc-gauge__zone--caution", "d")).toBe("M215.6 92.19 A90 90 0 0 1 207.94 165");
    const numerals = [...face.querySelectorAll("text")].map((t) => t.textContent);
    expect(numerals).toEqual(expect.arrayContaining(["0", "15", "30", "45", "60", "75"]));
  });

  it("rests the forecast pointer on the stop pin when the forecast passes the limit", () => {
    const face = dialFace(working());
    const pointer = attr(face, ".oc-gauge__forecast", "points")!.split(" ").map(Number);
    // The pointer's tip is on the pin's radius line, at the pin's angle.
    const [tx, ty] = [pointer[2]!, pointer[3]!];
    const angle = (Math.atan2(120 - ty, tx - 130) * 180) / Math.PI;
    expect(angle).toBeCloseTo(dialAngle(PIN), 1);
  });

  it("puts the forecast pointer on the scale when the forecast stays within the limit", () => {
    const v = view("working", (f) => {
      f.spend.hourly = f.spend.hourly!.map((h) => (h.hour === "2026-11-24T13:00:00Z" ? { ...h, usd: 2 } : h));
    });
    expect(v.runway.kind).toBe("within");
    const pointer = attr(dialFace(v), ".oc-gauge__forecast", "points")!.split(" ").map(Number);
    const angle = (Math.atan2(120 - pointer[3]!, pointer[2]! - 130) * 180) / Math.PI;
    expect(angle).toBeCloseTo(dialAngle(v.forecastUsd! / 75), 1);
  });

  it("paused for spend: the needle on the limit in failed, no forecast, the runway line in failed", () => {
    const gauge = mount(spendGauge(paused(), { face: "dial", storage: memory().storage }));
    const dial = gauge.querySelector(".oc-gauge__face--dial")!;
    expect(text(dial, ".oc-gauge__readout")).toBe("$75.00");
    expect(rotation(dial)).toBeCloseTo(90 - dialAngle(1), 4);
    expect(dial.querySelector(".oc-gauge__forecast")).toBeNull();
    expect(dial.querySelector(".oc-gauge__chip")).toBeNull();
    const line = gauge.querySelector<HTMLElement>(".oc-gauge__pause")!;
    expect(line.textContent).toBe("paused · resets 6:00 PM CST");
    expect(line.style.getPropertyValue("color")).toBe("var(--failed)");
  });

  it("with hourly null: no burn rate, so no forecast pointer or chip", () => {
    const gauge = mount(spendGauge(noHourly(), { face: "dial", storage: memory().storage }));
    const dial = gauge.querySelector(".oc-gauge__face--dial")!;
    expect(text(dial, ".oc-gauge__readout")).toBe("$41.20");
    expect(dial.querySelector(".oc-gauge__forecast")).toBeNull();
    expect(dial.querySelector(".oc-gauge__chip")).toBeNull();
    expect(text(gauge, ".oc-gauge__pause")).toBe("no burn rate yet");
    expect(dial.getAttribute("aria-label")).toBe("Spend $41.20 of $75 limit; no burn rate yet");
  });

  it("gives each gauge its own gradient ids", () => {
    const ids = (face: Element) => [...face.querySelectorAll("linearGradient")].map((g) => g.id);
    const a = ids(dialFace(working()));
    const b = ids(dialFace(working()));
    expect(new Set([...a, ...b]).size).toBe(6);
  });
});

describe("runway face", () => {
  it("labels the hour ticks in local time, as the crossing is", () => {
    const labels = [...runwayFace(working()).querySelectorAll("text")].map((t) => t.textContent);
    expect(labels).toContain("6 PM");
    expect(labels).not.toContain("18");
  });

  it("keeps ticks short and exact in zones outside the US, including half-hour ones", () => {
    const tz = process.env.TZ;
    try {
      for (const zone of ["Europe/London", "Asia/Kolkata"]) {
        process.env.TZ = zone;
        const labels = [...runwayFace(working()).querySelectorAll("text")].map((t) => t.textContent ?? "");
        const ticks = labels.filter((l) => /^\d{1,2}(:\d{2})? [AP]M$/.test(l));
        expect(ticks.length).toBe(5);
      }
      process.env.TZ = "Asia/Kolkata";
      expect([...runwayFace(working()).querySelectorAll("text")].some((t) => /:30 [AP]M$/.test(t.textContent ?? ""))).toBe(true);
    } finally {
      process.env.TZ = tz;
    }
  });

  it("working: today's line, the dashed projection, the cone, the bands and the crossing at 1:36 PM CST", () => {
    const face = runwayFace(working());
    expect(face.getAttribute("aria-label")).toBe("Spend $41.20 of $75 limit; projected to reach the limit at 1:36 PM CST");
    // The limit band ends at $75 and the caution band at $60, on a chart topped at $90.
    expect(attr(face, ".oc-gauge__band--limit", "height")).toBe("28.67");
    expect(attr(face, ".oc-gauge__band--caution", "y")).toBe("52.67");
    expect(attr(face, ".oc-gauge__band--caution", "height")).toBe("28.67");
    // Today's line ends at spend now, 14:20.
    const today = attr(face, ".oc-gauge__today", "points")!.split(" ");
    expect(today[0]).toBe("28,196");
    expect(today[today.length - 1]).toBe(`${Math.round((28 + (14 + 20 / 60) * (224 / 24)) * 100) / 100},${Math.round((196 - (41.2 / 90) * 172) * 100) / 100}`);
    // The projection is dashed and starts where today's line ends.
    const projection = face.querySelector(".oc-gauge__projection")!;
    expect(projection.getAttribute("stroke-dasharray")).toBe("4 3");
    expect(projection.getAttribute("points")!.split(" ")[0]).toBe(today[today.length - 1]);
    expect(face.querySelector(".oc-gauge__cone")).not.toBeNull();
    // The crossing marker sits on the limit line at 19:37.
    expect(text(face, ".oc-gauge__crossing-label")).toBe("PAUSES 1:36 PM CST");
    expect(attr(face, ".oc-gauge__crossing", "cy")).toBe("52.67");
    expect(Number(attr(face, ".oc-gauge__crossing", "cx"))).toBeCloseTo(28 + ((19 * 60 + 37) / 1440) * 224, 0);
  });

  it("with hourly null: the bands and spend now, but no cone and, without a burn rate, no projection", () => {
    const face = runwayFace(noHourly());
    expect(face.querySelector(".oc-gauge__cone")).toBeNull();
    expect(face.querySelector(".oc-gauge__projection")).toBeNull();
    expect(face.querySelector(".oc-gauge__crossing")).toBeNull();
    expect(face.querySelector(".oc-gauge__band--limit")).not.toBeNull();
    // Only spend now: no series to draw today's shape from.
    expect(attr(face, ".oc-gauge__today", "points")!.split(" ")).toHaveLength(1);
    expect(text(face, ".oc-gauge__readout")).toBe("$41.20");
  });

  it("draws the projection without the cone when the hourly series has no spread", () => {
    const v = view("working", (f) => {
      f.spend.hourly = [
        { hour: "2026-11-24T12:00:00Z", usd: 6.4 },
        { hour: "2026-11-24T13:00:00Z", usd: 6.4 },
      ];
    });
    expect(hourlySpread(v)).toBe(0);
    const face = runwayFace(v);
    expect(face.querySelector(".oc-gauge__projection")).not.toBeNull();
    expect(face.querySelector(".oc-gauge__cone")).toBeNull();
  });

  it("paused for spend: no projection or cone, and the crossing at the pause, 1:36 PM CST", () => {
    const face = runwayFace(paused());
    expect(face.getAttribute("aria-label")).toBe("Spend reached the $75 limit at 1:37 PM CST; paused until 6:00 PM CST");
    expect(face.querySelector(".oc-gauge__projection")).toBeNull();
    expect(face.querySelector(".oc-gauge__cone")).toBeNull();
    expect(text(face, ".oc-gauge__crossing-label")).toBe("PAUSED 1:37 PM CST");
    expect(text(face, ".oc-gauge__readout")).toBe("$75.00");
    expect(attr(face, ".oc-gauge__readout", "fill")).toBe("var(--failed)");
  });

  it("paused with no spend pause on the feed: no crossing and no invented time", () => {
    const missing = runwayFace(
      view("paused-spend", (f) => {
        f.pause = null;
      }),
    );
    expect(missing.querySelector(".oc-gauge__crossing")).toBeNull();
    expect(missing.querySelector(".oc-gauge__crossing-label")).toBeNull();
    expect(missing.getAttribute("aria-label")).toBe("Spend reached the $75 limit; paused until 6:00 PM CST");
    const operator = runwayFace(
      view("paused-spend", (f) => {
        f.pause = { ...f.pause!, reason: "operator" };
      }),
    );
    expect(operator.querySelector(".oc-gauge__crossing")).toBeNull();
    expect(operator.querySelector(".oc-gauge__crossing-label")).toBeNull();
  });

  it("keeps today's line at or under spend now, and on the hours", () => {
    const points = todayPoints(working());
    expect(points[0]).toEqual([Date.parse("2026-11-24T00:00:00Z"), 0]);
    expect(points.at(-1)).toEqual([Date.parse("2026-11-24T14:20:00Z"), 41.2]);
    expect(points.every(([, v]) => v <= 41.2)).toBe(true);
    // 00:00, the 14 full hours to 14:00, then 14:20.
    expect(points).toHaveLength(16);
  });

  it("measures the spread from the first hour with spend, not the night", () => {
    const spread = hourlySpread(working())!;
    const values = [2.27, 3.0, 4.1, 5.2, 6.0, 5.8, 6.3, 6.4];
    const mean = values.reduce((a, b) => a + b) / values.length;
    const expected = Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - 1));
    expect(spread).toBeCloseTo(expected, 10);
  });
});

describe("Dial/Runway toggle", () => {
  it("shows Dial by default and marks the selected key", () => {
    const gauge = mount(spendGauge(working(), { storage: memory().storage }));
    expect(gauge.classList.contains("oc-gauge--runway")).toBe(false);
    const tabs = [...gauge.querySelectorAll(".oc-seg__key")];
    expect(tabs.map((t) => [t.textContent, t.getAttribute("aria-selected")])).toEqual([
      ["Dial", "true"],
      ["Runway", "false"],
    ]);
    expect(gauge.querySelector(".oc-seg")!.getAttribute("role")).toBe("tablist");
  });

  it("switches the face and saves the choice", () => {
    const { items, storage } = memory();
    const gauge = mount(spendGauge(working(), { storage }));
    gauge.querySelectorAll<HTMLButtonElement>(".oc-seg__key")[1]!.click();
    expect(gauge.classList.contains("oc-gauge--runway")).toBe(true);
    expect(gauge.querySelectorAll(".oc-seg__key")[1]!.getAttribute("aria-selected")).toBe("true");
    expect(items.get(FACE_KEY)).toBe("runway");
    // A new gauge on this device opens on Runway.
    expect(spendGauge(working(), { storage }).classList.contains("oc-gauge--runway")).toBe(true);
  });

  it("moves between keys with the arrow keys", () => {
    const gauge = mount(spendGauge(working(), { storage: memory().storage }));
    const dial = gauge.querySelector<HTMLButtonElement>(".oc-seg__key")!;
    dial.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(gauge.classList.contains("oc-gauge--runway")).toBe(true);
  });

  it("falls back to Dial when storage fails, and still switches", () => {
    expect(loadFace(broken)).toBe("dial");
    expect(() => saveFace("runway", broken)).not.toThrow();
    expect(
      loadFace(() => {
        throw new Error("no localStorage");
      }),
    ).toBe("dial");
    const gauge = mount(spendGauge(working(), { storage: broken }));
    expect(gauge.classList.contains("oc-gauge--runway")).toBe(false);
    gauge.querySelectorAll<HTMLButtonElement>(".oc-seg__key")[1]!.click();
    expect(gauge.classList.contains("oc-gauge--runway")).toBe(true);
  });

  it("ignores a saved value it doesn't know", () => {
    const { items, storage } = memory();
    items.set(FACE_KEY, "<script>");
    expect(loadFace(storage)).toBe("dial");
  });

  it("uses the page's local storage by default", () => {
    const { items, storage } = memory();
    const before = Object.getOwnPropertyDescriptor(window, "localStorage");
    Object.defineProperty(window, "localStorage", { value: storage(), configurable: true });
    try {
      saveFace("runway");
      expect(items.get(FACE_KEY)).toBe("runway");
      expect(loadFace()).toBe("runway");
    } finally {
      if (before) Object.defineProperty(window, "localStorage", before);
      else delete (window as { localStorage?: Storage }).localStorage;
    }
  });
});

describe("pager strip", () => {
  it("working: spend and limit, the bullet bar, the runway line, the burn rate and forecast", () => {
    const strip = mount(spendStrip(working()));
    expect(text(strip, ".oc-gauge__readout")).toBe("$41.20");
    expect(strip.textContent).toContain("of $75 limit");
    const bar = strip.querySelector<HTMLElement>(".oc-bullet__bar")!;
    expect(bar.style.getPropertyValue("--safe")).toBe("80%");
    expect(strip.querySelector<HTMLElement>(".oc-bullet__fill")!.style.getPropertyValue("--v")).toBe("54.9%");
    expect(strip.querySelector(".oc-bullet__limit")).not.toBeNull();
    expect(text(strip, ".oc-gauge__pause")).toBe("pauses 1:36 PM CST · 5h 17m");
    expect(text(strip, ".oc-alarm__meta")).toBe("burning $6.40/h · ◇ $103 by 6:00 PM CST at this rate");
  });

  it("within the limit: the runway line reads so", () => {
    const v = view("working", (f) => {
      f.spend.hourly = f.spend.hourly!.map((h) => (h.hour === "2026-11-24T13:00:00Z" ? { ...h, usd: 2 } : h));
    });
    expect(text(spendStrip(v), ".oc-gauge__pause")).toBe("within limit today");
  });

  it("paused for spend: the value in failed, a full bar, no forecast", () => {
    const strip = mount(spendStrip(paused()));
    const value = strip.querySelector<HTMLElement>(".oc-gauge__readout")!;
    expect(value.textContent).toBe("$75.00");
    expect(value.style.getPropertyValue("color")).toBe("var(--failed)");
    expect(strip.querySelector<HTMLElement>(".oc-bullet__fill")!.style.getPropertyValue("--v")).toBe("100%");
    expect(text(strip, ".oc-gauge__pause")).toBe("paused · resets 6:00 PM CST");
    expect(strip.querySelector(".oc-alarm__meta")).toBeNull();
  });

  it("with hourly null: no burn line", () => {
    const strip = spendStrip(noHourly());
    expect(text(strip, ".oc-gauge__pause")).toBe("no burn rate yet");
    expect(strip.querySelector(".oc-alarm__meta")).toBeNull();
    expect(burnLine(noHourly())).toBeNull();
  });
});

describe("forecast chip", () => {
  it("names the reset in UTC, as 6:00 PM CST at midnight", () => {
    expect(forecastChip(working())).toBe("◇ $103 by 6:00 PM CST");
    expect(forecastChip(paused())).toBeNull();
    expect(forecastChip(noHourly())).toBeNull();
  });
});
