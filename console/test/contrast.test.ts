// Contrast of every text and UI-part colour against the ground it sits on, from
// design/tokens.css (#151). WCAG 2.x AA: 4.5:1 for text, 3:1 for UI parts.
// The console has one theme (dark), so there is one set of pairs.
import { describe, expect, it } from "vitest";

const source = Object.values(
  import.meta.glob<{ color: { tokens: { name: string; value: string }[] } }>("../design/tokens.json", {
    eager: true,
    import: "default",
  }),
)[0]!;

const tokens = new Map(source.color.tokens.filter((t) => /^#[0-9a-f]{6}$/i.test(t.value)).map((t) => [t.name, t.value]));

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(fg: string, bg: string): number {
  const [hi, lo] = [luminance(tokens.get(fg)!), luminance(tokens.get(bg)!)].sort((a, b) => b - a) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = 4.5;
const UI = 3;

/** Grounds text sits on: both stops of every gradient, and the flat wells. */
const GROUNDS = ["chassis-top", "chassis-bottom", "panel-top", "panel-bottom", "well", "well-top", "key-top", "key-bottom"];
const STATE_TEXT = ["running", "waiting", "blocked", "approval", "failed", "merged"];

type Pair = { fg: string; bg: string; min: number };
const pairs: Pair[] = [
  ...["text-1", "text-2", "text-3", ...STATE_TEXT].flatMap((fg) => GROUNDS.map((bg) => ({ fg, bg, min: TEXT }))),
  // The stopped colour is a UI part: the strike-through and the token outline.
  ...GROUNDS.map((bg) => ({ fg: "stopped", bg, min: UI })),
  // Dark text on lit lamps, tags and tokens; light text on the lit keys.
  ...["caution-top", "caution-bottom", "blocked"].map((bg) => ({ fg: "on-caution", bg, min: TEXT })),
  ...["warning-top", "warning-bottom", "failed"].map((bg) => ({ fg: "on-warning", bg, min: TEXT })),
  { fg: "well", bg: "approval", min: TEXT },
  ...["stop-top", "stop-bottom"].map((bg) => ({ fg: "on-stop", bg, min: TEXT })),
  ...["signal-top", "signal-bottom"].map((bg) => ({ fg: "text-bright", bg, min: TEXT })),
];

/**
 * Pairs below AA today. Raising them means changing tokens.css, which needs the
 * operator's go-ahead (#151). Each one the token change fixes comes out of this
 * list, and the test below fails until it does.
 */
const KNOWN_BELOW_AA = new Set<string>(
  [
    ...["chassis-top", "chassis-bottom", "panel-top", "panel-bottom", "well-top", "key-top", "key-bottom"].map((bg) => `text-3 on ${bg}`),
    ...["chassis-top", "panel-top", "panel-bottom", "key-top", "key-bottom"].map((bg) => `stopped on ${bg}`),
    "waiting on key-top",
    "running on key-top",
    "running on key-bottom",
    "failed on key-top",
    "failed on key-bottom",
    "on-stop on stop-top",
    "text-bright on signal-top",
  ],
);

function split(id: string): [string, string] {
  const [fg, bg] = id.split(" on ") as [string, string];
  return [fg, bg];
}
function ratioOf(id: string): number {
  return ratio(...split(id));
}
function minOf(id: string): number {
  return pairs.find((p) => `${p.fg} on ${p.bg}` === id)!.min;
}

describe("contrast", () => {
  it("reads every token it needs", () => {
    for (const p of pairs) {
      expect(tokens.has(p.fg), p.fg).toBe(true);
      expect(tokens.has(p.bg), p.bg).toBe(true);
    }
  });

  it("matches the WCAG reference ratios", () => {
    expect(ratio("text-1", "chassis-bottom")).toBeCloseTo(15.4, 1);
    expect(ratio("text-3", "panel-top")).toBeCloseTo(3.67, 2);
  });

  it("meets AA for every pair, except the ones listed as known", () => {
    const failing = pairs
      .map((p) => ({ id: `${p.fg} on ${p.bg}`, r: ratio(p.fg, p.bg), min: p.min }))
      .filter((p) => p.r < p.min && !KNOWN_BELOW_AA.has(p.id))
      .map((p) => `${p.id}: ${p.r.toFixed(2)} < ${p.min}`);
    expect(failing).toEqual([]);
  });

  it("drops a pair from the known list once it passes", () => {
    const fixed = [...KNOWN_BELOW_AA].filter((id) => ratioOf(id) >= minOf(id));
    expect(fixed).toEqual([]);
  });
});
