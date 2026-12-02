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

/** Grounds text sits on: both stops of every gradient, the flat wells, the bezel and the redacted track. */
const GROUNDS = ["chassis-top", "chassis-bottom", "panel-top", "panel-bottom", "well", "well-top", "seam", "dial-track"];
const KEYS = ["key-top", "key-bottom"];
const STATE_TEXT = ["running", "waiting", "blocked", "approval", "failed", "merged"];

type Pair = { fg: string; bg: string; min: number };
const pairs: Pair[] = [
  ...["text-1", "text-2", "text-3", ...STATE_TEXT].flatMap((fg) => GROUNDS.map((bg) => ({ fg, bg, min: TEXT }))),
  // The stopped colour is a UI part: the strike-through and the token outline.
  ...GROUNDS.map((bg) => ({ fg: "stopped", bg, min: UI })),
  // Keys carry only text-1 (label) and text-2 (the out-link arrow), per components.css.
  // The dimmer text and state colours are never set on a key, so they aren't checked there.
  ...["text-1", "text-2"].flatMap((fg) => KEYS.map((bg) => ({ fg, bg, min: TEXT }))),
  // Dark text on lit lamps, tags and tokens; light text on the lit keys.
  ...["caution-top", "caution-bottom", "blocked"].map((bg) => ({ fg: "on-caution", bg, min: TEXT })),
  ...["warning-top", "warning-bottom", "failed"].map((bg) => ({ fg: "on-warning", bg, min: TEXT })),
  { fg: "well", bg: "approval", min: TEXT },
  ...["stop-top", "stop-bottom"].map((bg) => ({ fg: "on-stop", bg, min: TEXT })),
  ...["signal-top", "signal-bottom"].map((bg) => ({ fg: "text-bright", bg, min: TEXT })),
];

describe("contrast", () => {
  it("reads every token it needs", () => {
    for (const p of pairs) {
      expect(tokens.has(p.fg), p.fg).toBe(true);
      expect(tokens.has(p.bg), p.bg).toBe(true);
    }
  });

  it("matches the WCAG reference ratios", () => {
    expect(ratio("text-1", "chassis-bottom")).toBeCloseTo(15.4, 1);
    expect(ratio("text-3", "panel-top")).toBeCloseTo(4.79, 2);
  });

  it("meets AA for every pair", () => {
    const failing = pairs
      .map((p) => ({ id: `${p.fg} on ${p.bg}`, r: ratio(p.fg, p.bg), min: p.min }))
      .filter((p) => p.r < p.min)
      .map((p) => `${p.id}: ${p.r.toFixed(2)} < ${p.min}`);
    expect(failing).toEqual([]);
  });
});
