// Contrast of every text and UI-part colour against the ground it sits on, from
// design/tokens.json (#151). WCAG 2.x AA: 4.5:1 for text, 3:1 for UI parts.
// Every pair is checked in both themes: dark (`value`) and light (`light`).
import { describe, expect, it } from "vitest";

type Token = { name: string; value: string; light?: string };
const source = Object.values(
  import.meta.glob<{ color: { tokens: Token[] } }>("../design/tokens.json", {
    eager: true,
    import: "default",
  }),
)[0]!;

const THEMES = ["dark", "light"] as const;
type Theme = (typeof THEMES)[number];
const hex = (v: string | undefined): v is string => v !== undefined && /^#[0-9a-f]{6}$/i.test(v);
const palettes: Record<Theme, Map<string, string>> = {
  dark: new Map(source.color.tokens.filter((t) => hex(t.value)).map((t) => [t.name, t.value])),
  light: new Map(source.color.tokens.filter((t) => hex(t.light)).map((t) => [t.name, t.light!])),
};

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(fg: string, bg: string, theme: Theme = "dark"): number {
  const tokens = palettes[theme];
  const [hi, lo] = [luminance(tokens.get(fg)!), luminance(tokens.get(bg)!)].sort((a, b) => b - a) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = 4.5;
const UI = 3;

/** Grounds text sits on: both stops of every gradient, the flat wells, the bezel and the redacted track. */
const GROUNDS = ["chassis-top", "chassis-bottom", "panel-top", "panel-bottom", "well", "well-top", "seam", "dial-track"];
const KEYS = ["key-top", "key-bottom"];
const ACTIONS = ["merge", "answer", "handson", "unstick", "deploy", "plan"];
const STATE_TEXT = ["running", "waiting", "blocked", "approval", "failed", "merged"];

/** `only`: the pair exists in one theme. */
type Pair = { fg: string; bg: string; min: number; only?: Theme };
const pairs: Pair[] = [
  ...["text-1", "text-2", "text-3", ...STATE_TEXT].flatMap((fg) => GROUNDS.map((bg) => ({ fg, bg, min: TEXT }))),
  // The stopped colour is a UI part: the strike-through and the token outline.
  ...GROUNDS.map((bg) => ({ fg: "stopped", bg, min: UI })),
  // Keys carry only text-1 (label) and text-2 (the out-link arrow), per components.css.
  // The dimmer text and state colours are never set on a key, so they aren't checked there.
  ...["text-1", "text-2"].flatMap((fg) => KEYS.map((bg) => ({ fg, bg, min: TEXT }))),
  // Dark text on lit lamps, tags and tokens; light text on the lit keys.
  ...["caution-top", "caution-bottom"].map((bg) => ({ fg: "on-caution", bg, min: TEXT })),
  ...["warning-top", "warning-bottom"].map((bg) => ({ fg: "on-warning", bg, min: TEXT })),
  // Filled blocked and failed tokens sit on the state colour in dark. In light the state colours are
  // dark enough for text, so components.css fills those tokens with caution-bottom and warning-bottom.
  { fg: "on-caution", bg: "blocked", min: TEXT, only: "dark" },
  { fg: "on-warning", bg: "failed", min: TEXT, only: "dark" },
  { fg: "well", bg: "approval", min: TEXT },
  ...["stop-top", "stop-bottom"].map((bg) => ({ fg: "on-stop", bg, min: TEXT })),
  ...["signal-top", "signal-bottom"].map((bg) => ({ fg: "text-bright", bg, min: TEXT })),
  // Phase 2: each action label's text on its own ground.
  ...ACTIONS.map((a) => ({ fg: `act-${a}`, bg: `act-${a}-bg`, min: TEXT })),
  // Phase 2: the needs edge and bar segments are UI parts, on cards, wells and bar tracks.
  ...GROUNDS.filter((bg) => bg !== "seam").map((bg) => ({ fg: "needs", bg, min: UI })),
];

describe("contrast", () => {
  it("reads every token it needs, in both themes", () => {
    for (const theme of THEMES)
      for (const p of pairs.filter((x) => (x.only ?? theme) === theme)) {
        expect(palettes[theme].has(p.fg), `${theme} ${p.fg}`).toBe(true);
        expect(palettes[theme].has(p.bg), `${theme} ${p.bg}`).toBe(true);
      }
  });

  it("matches the WCAG reference ratios", () => {
    expect(ratio("text-1", "chassis-bottom")).toBeCloseTo(15.4, 1);
    expect(ratio("text-3", "panel-top")).toBeCloseTo(4.79, 2);
  });

  it.each(THEMES)("meets AA for every pair (%s)", (theme) => {
    const failing = pairs
      .filter((p) => (p.only ?? theme) === theme)
      .map((p) => ({ id: `${p.fg} on ${p.bg}`, r: ratio(p.fg, p.bg, theme), min: p.min }))
      .filter((p) => p.r < p.min)
      .map((p) => `${p.id}: ${p.r.toFixed(2)} < ${p.min}`);
    expect(failing).toEqual([]);
  });
});
