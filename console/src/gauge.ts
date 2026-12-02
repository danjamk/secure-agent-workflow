/**
 * The spend gauge (W1-4): `EnvelopeDial` with its Dial and Runway faces, the
 * Dial/Runway toggle, and the pager's collapsed strip. Geometry follows
 * `console/design/components/EnvelopeDial.md` and the reference screens'
 * 260 x 236 face.
 *
 * Every number here comes from W1-2's `SpendView`, so the faces, the strip and
 * the rest of the screen never disagree. Text goes in as text nodes, styles go
 * through the CSSOM (the CSP blocks `style` attributes), and every color is a
 * design token chosen here, never a value from the feed.
 */
import { apiEquivalentCap, usd } from "./components.js";
import { append, el, svg } from "./dom.js";
import { clock, type SpendView, type SpendZone } from "./view.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// ---- Shared ----------------------------------------------------------------

/** The zone's color token: the needle, the readout and the strip's fill. */
export const ZONE_COLOR: Record<SpendZone, "running" | "blocked" | "failed"> = {
  safe: "running",
  caution: "blocked",
  limit: "failed",
};

const token = (name: string) => `var(--${name})`;

/** "$75" for whole dollars, else "$75.50": the limit and the scale. */
export function limitUsd(value: number): string {
  return Number.isInteger(value) ? `$${value}` : usd(value);
}

/** "◇ $103 by 24:00 UTC", or null without a forecast or while paused for spend. */
export function forecastChip(view: SpendView): string | null {
  if (view.forecastUsd === null || view.runway.kind === "paused") return null;
  return `◇ $${Math.round(view.forecastUsd)} by ${clock(view.resetsAt)}`;
}

/** Two decimals at most, for SVG coordinates. */
const n = (value: number) => String(Math.round(value * 100) / 100);

/** Sets CSS properties through the CSSOM, which the CSP allows. */
function css(node: HTMLElement | SVGElement, props: Record<string, string>): void {
  for (const [name, value] of Object.entries(props)) node.style.setProperty(name, value);
}

/** An SVG text node with its font set through the CSSOM. */
function label(x: number, y: number, text: string, font: string, fill: string, anchor = "middle"): SVGElement {
  const node = svg("text", { x: n(x), y: n(y), "text-anchor": anchor, fill });
  css(node, { font });
  node.textContent = text;
  return node;
}

const MONO_11 = "500 11px var(--font-mono)";
const LABEL_9 = "400 9px var(--font-label)";

/** Gradient ids are per document, so each gauge gets its own. */
let gaugeCount = 0;

// ---- Dial face -------------------------------------------------------------

const CX = 130;
const CY = 120;
/** The zone band's radius. */
const R = 90;
/** The scale runs 240° clockwise from 210° (lower left) to -30° (lower right). */
const START_DEG = 210;
const SWEEP_DEG = 240;
/** The stop pin sits just past the limit, as a share of the scale. */
export const PIN = 1.07;

/** The angle of a share of the scale, in degrees, counterclockwise from 3 o'clock. */
export function dialAngle(share: number): number {
  return START_DEG - SWEEP_DEG * Math.min(PIN, Math.max(0, share));
}

function polar(share: number, r: number): [number, number] {
  const a = (dialAngle(share) * Math.PI) / 180;
  return [CX + r * Math.cos(a), CY - r * Math.sin(a)];
}

function arc(from: number, to: number, r: number): string {
  const [x0, y0] = polar(from, r);
  const [x1, y1] = polar(to, r);
  const large = SWEEP_DEG * (to - from) > 180 ? 1 : 0;
  return `M${n(x0)} ${n(y0)} A${r} ${r} 0 ${large} 1 ${n(x1)} ${n(y1)}`;
}

function radial(share: number, r0: number, r1: number, stroke: string, width: number): SVGElement {
  const [x1, y1] = polar(share, r0);
  const [x2, y2] = polar(share, r1);
  return svg("line", { x1: n(x1), y1: n(y1), x2: n(x2), y2: n(y2), stroke, "stroke-width": width });
}

function gradient(id: string, top: string, bottom: string): SVGElement {
  return svg(
    "linearGradient",
    { id, x1: 0, y1: 0, x2: 0, y2: 1 },
    svg("stop", { offset: 0, "stop-color": token(top) }),
    svg("stop", { offset: 1, "stop-color": token(bottom) }),
  );
}

/** Major ticks at fifths of the limit ($15 on $75), minor ticks at fifteenths ($5). */
function scale(limit: number): SVGElement[] {
  const nodes: SVGElement[] = [];
  for (let i = 0; i <= 15; i++) {
    const share = i / 15;
    if (i % 3 === 0) {
      nodes.push(radial(share, 96, 82, token("text-2"), 1.75));
      const [x, y] = polar(share, 70);
      const value = (limit * i) / 15;
      const text = Number.isInteger(value) ? String(value) : value.toFixed(1);
      nodes.push(label(x, y + 4, text, MONO_11, token("text-2")));
    } else {
      nodes.push(radial(share, 96, 88, token("text-3"), 1));
    }
  }
  return nodes;
}

/** A needle pointing straight up from the hub; the CSSOM rotates it into place. */
const NEEDLE = `${n(CX + 4.5)} ${CY + 14} ${CX} ${CY - 86} ${n(CX - 4.5)} ${CY + 14}`;

function needle(share: number, fill: string): SVGElement {
  const node = svg("polygon", { class: "oc-gauge__needle", points: NEEDLE, fill });
  css(node, {
    "transform-origin": `${CX}px ${CY}px`,
    transform: `rotate(${n(90 - dialAngle(share))}deg)`,
    transition: "transform 600ms cubic-bezier(.2,0,0,1)",
  });
  return node;
}

/** The hollow forecast pointer on the outer rim, its tip toward the hub. */
function forecastPointer(share: number): SVGElement {
  const a = (dialAngle(share) * Math.PI) / 180;
  const ux = Math.cos(a);
  const uy = -Math.sin(a);
  const at = (r: number, side: number) => `${n(CX + r * ux - side * uy)} ${n(CY + r * uy + side * ux)}`;
  return svg("polygon", {
    class: "oc-gauge__forecast",
    points: `${at(102, 4.5)} ${at(82, 0)} ${at(102, -4.5)}`,
    fill: token("well"),
    stroke: token("failed"),
    "stroke-width": 1.5,
    "stroke-linejoin": "round",
  });
}

export function dialLabel(view: SpendView): string {
  const spend = `Spend ${usd(view.todayUsd)} of ${limitUsd(view.limitUsd)} limit`;
  if (view.runway.kind === "paused") return `${spend}; queue paused for spend until ${clock(view.resetsAt)}`;
  if (view.forecastUsd === null) return `${spend}; no burn rate yet`;
  return `${spend}; projected $${Math.round(view.forecastUsd)} by midnight UTC`;
}

/** The Dial face: housing, scale and zones, the spend needle, the forecast pointer and the readouts. */
export function dialFace(view: SpendView): SVGElement {
  const id = `oc-gauge-${++gaugeCount}`;
  const limit = view.limitUsd;
  const share = (usdValue: number) => (limit > 0 ? usdValue / limit : PIN);
  const caution = Math.min(1, share(view.cautionUsd));
  const color = token(ZONE_COLOR[view.zone]);
  const spendShare = share(view.todayUsd);

  const face = svg(
    "svg",
    { class: "oc-gauge__face oc-gauge__face--dial", viewBox: "0 0 260 236", role: "img", "aria-label": dialLabel(view) },
    svg("defs", {}, gradient(`${id}-bz`, "key-top", "seam"), gradient(`${id}-fc`, "well-top", "well"), gradient(`${id}-hb`, "key-top", "seam")),
    // Housing: bezel, its top highlight, the inner lip and the face.
    svg("circle", { cx: CX, cy: CY, r: 114, fill: `url(#${id}-bz)` }),
    svg("path", { d: "M24 120 A106 106 0 0 1 236 120", fill: "none", stroke: "rgba(255,255,255,.14)" }),
    svg("circle", { cx: CX, cy: CY, r: 104, fill: token("seam") }),
    svg("circle", { cx: CX, cy: CY, r: 101, fill: `url(#${id}-fc)` }),
    // The zones: the track, safe up to caution, caution up to the limit.
    svg("path", { d: arc(0, 1, R), fill: "none", stroke: token("dial-track"), "stroke-width": 8 }),
    svg("path", { class: "oc-gauge__zone--safe", d: arc(0, caution, R), fill: "none", stroke: token("running"), "stroke-width": 3, opacity: ".5" }),
    svg("path", { class: "oc-gauge__zone--caution", d: arc(caution, 1, R), fill: "none", stroke: token("blocked"), "stroke-width": 3 }),
    ...scale(limit),
    // The limit mark and the stop pin just past it.
    radial(1, 99, 78, token("failed"), 3),
  );
  const [px, py] = polar(PIN, R);
  append(face, svg("circle", { class: "oc-gauge__pin", cx: n(px), cy: n(py), r: 3, fill: token("text-3") }));

  // Past the limit, the forecast pointer rests on the stop pin. Paused, spend stops, so no forecast.
  if (view.forecastUsd !== null && view.runway.kind !== "paused") append(face, forecastPointer(share(view.forecastUsd)));

  const shadow = svg("g", { transform: "translate(1.5,2.5)" }, needle(spendShare, "rgba(0,0,0,.55)"));
  append(
    face,
    shadow,
    needle(spendShare, color),
    svg("circle", { cx: CX, cy: CY, r: 10, fill: `url(#${id}-hb)`, stroke: token("seam") }),
    svg("circle", { cx: 128, cy: 117, r: 3, fill: "rgba(255,255,255,.18)" }),
    // The faint glass arc over the upper half.
    svg("path", { d: "M48 90 Q130 2 212 90 Q130 42 48 90Z", fill: "rgba(255,255,255,.035)" }),
  );

  const readout = label(CX, 164, usd(view.todayUsd), "500 24px var(--font-mono)", color);
  readout.setAttribute("class", "oc-gauge__readout");
  css(readout, { "letter-spacing": "-.5px" });
  const limitText = label(CX, 180, `LIMIT ${limitUsd(limit)}`, LABEL_9, token("text-3"));
  css(limitText, { "letter-spacing": ".8px" });
  append(face, readout, limitText);

  const chip = forecastChip(view);
  if (chip !== null) {
    // About 6.6px a character at 11px mono, plus padding.
    const width = Math.ceil(chip.length * 6.6 + 14);
    append(
      face,
      svg("rect", { x: n(CX - width / 2), y: 193, width, height: 18, rx: 3, fill: token("well"), stroke: token("failed"), "stroke-opacity": ".6" }),
    );
    const text = label(CX, 206, chip, MONO_11, token("failed"));
    text.setAttribute("class", "oc-gauge__chip");
    append(face, text);
  }
  return face;
}

// ---- Runway face -----------------------------------------------------------

const X0 = 28;
const X1 = 252;
const Y0 = 24;
const Y1 = 196;
/** The chart's top is 120% of the limit, so the limit band shows above the line. */
const HEADROOM = 1.2;

/**
 * Hourly spend's standard deviation, from the full hours since the first hour
 * with spend today, or null with fewer than two. Hours before the first spend
 * are night, not variance.
 */
export function hourlySpread(view: SpendView): number | null {
  if (view.hourly.length === 0) return null;
  const start = Date.parse(view.resetsAt) - DAY;
  const lastFull = Math.floor((view.asOf - start) / HOUR); // hours [0, lastFull) are complete
  const byHour = new Map(view.hourly.map((h) => [Math.floor((Date.parse(h.hour) - start) / HOUR), h.usd]));
  const first = Math.min(...byHour.keys());
  const values: number[] = [];
  for (let i = first; i < lastFull; i++) values.push(byHour.get(i) ?? 0);
  if (values.length < 2) return null;
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

/** Today's spend so far: $0 at 00:00, the running total at each full hour, then spend now. */
export function todayPoints(view: SpendView): Array<[number, number]> {
  const start = Date.parse(view.resetsAt) - DAY;
  const points: Array<[number, number]> = [];
  if (view.hourly.length > 0) {
    const byHour = new Map(view.hourly.map((h) => [Date.parse(h.hour), h.usd]));
    let total = 0;
    points.push([start, 0]);
    for (let t = start + HOUR; t <= view.asOf; t += HOUR) {
      total += byHour.get(t - HOUR) ?? 0;
      points.push([t, Math.min(total, view.todayUsd)]);
    }
  }
  points.push([view.asOf, view.todayUsd]);
  return points;
}

export function runwayLabel(view: SpendView): string {
  const limit = limitUsd(view.limitUsd);
  const spend = `Spend ${usd(view.todayUsd)} of ${limit} limit`;
  switch (view.runway.kind) {
    case "paused":
      return `Spend reached the ${limit} limit${view.pausedAt ? ` at ${clock(view.pausedAt)}` : ""}; paused until ${clock(view.resetsAt)}`;
    case "pauses":
      return `${spend}; projected to reach the limit at ${clock(view.runway.at)}`;
    case "within":
      return `${spend}; projected $${Math.round(view.forecastUsd ?? view.todayUsd)} by midnight UTC, within the limit`;
    case "unknown":
      return `${spend}; no burn rate yet`;
  }
}

/** An axis tick in the browser's time zone, "6 PM", or "5:30 AM" in a half-hour zone, with no zone label. The day runs reset to reset, so it needn't start at local midnight. */
function hourTick(at: number): string {
  return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit" }).format(at).replace(/\u202f/g, " ").replace(":00 ", " ");
}

/** The Runway face: today 00 to 24, the bands, today's line, the projection and its cone, and the crossing. */
export function runwayFace(view: SpendView): SVGElement {
  const start = Date.parse(view.resetsAt) - DAY;
  const reset = Date.parse(view.resetsAt);
  const top = Math.max(view.limitUsd, view.todayUsd / HEADROOM, 1) * HEADROOM;
  const x = (t: number) => X0 + ((Math.min(reset, Math.max(start, t)) - start) / DAY) * (X1 - X0);
  const y = (v: number) => Y1 - (Math.min(top, Math.max(0, v)) / top) * (Y1 - Y0);
  const pts = (points: Array<[number, number]>) => points.map(([t, v]) => `${n(x(t))},${n(y(v))}`).join(" ");
  const yLimit = y(view.limitUsd);
  const yCaution = y(view.cautionUsd);
  const color = token(ZONE_COLOR[view.zone]);

  const face = svg(
    "svg",
    { class: "oc-gauge__face oc-gauge__face--runway", viewBox: "0 0 260 236", role: "img", "aria-label": runwayLabel(view) },
    svg("rect", { x: X0, y: Y0, width: X1 - X0, height: Y1 - Y0, rx: 3, fill: token("dial-track") }),
    svg("rect", { class: "oc-gauge__band--limit", x: X0, y: Y0, width: X1 - X0, height: n(yLimit - Y0), fill: token("failed"), opacity: ".12" }),
    svg("rect", { class: "oc-gauge__band--caution", x: X0, y: n(yLimit), width: X1 - X0, height: n(yCaution - yLimit), fill: token("blocked"), opacity: ".08" }),
    svg("line", { x1: X0, y1: n(yLimit), x2: X1, y2: n(yLimit), stroke: token("failed"), "stroke-width": 1.5 }),
    svg("line", { x1: X0, y1: n(yCaution), x2: X1, y2: n(yCaution), stroke: token("blocked"), "stroke-dasharray": "2 3" }),
  );
  for (const hour of [0, 6, 12, 18, 24]) {
    const hx = X0 + (hour / 24) * (X1 - X0);
    append(
      face,
      svg("line", { x1: n(hx), y1: Y1, x2: n(hx), y2: Y1 + 4, stroke: token("text-3") }),
      label(hx, 212, hourTick(start + hour * HOUR), LABEL_9, token("text-3")),
    );
  }

  // The projection and its cone, from spend now to the reset. Not while paused: nothing new starts.
  const projecting = view.runway.kind !== "paused" && view.burnUsdPerHour !== null && view.forecastUsd !== null;
  if (projecting) {
    const burn = view.burnUsdPerHour ?? 0;
    const spread = hourlySpread(view);
    if (spread !== null && spread > 0) {
      // Spend over h hours varies by spread * sqrt(h); it never falls below spend now.
      const upper: Array<[number, number]> = [];
      const lower: Array<[number, number]> = [];
      for (let t = view.asOf; ; t = Math.min(reset, t + HOUR)) {
        const h = Math.max(0, t - view.asOf) / HOUR;
        upper.push([t, view.todayUsd + burn * h + spread * Math.sqrt(h)]);
        lower.push([t, Math.max(view.todayUsd, view.todayUsd + burn * h - spread * Math.sqrt(h))]);
        if (t >= reset) break;
      }
      append(
        face,
        svg("polygon", { class: "oc-gauge__cone", points: pts([...upper, ...lower.reverse()]), fill: token("text-2"), opacity: ".12" }),
      );
    }
    // Stop the dashed line where it leaves the chart, so its slope stays true.
    const forecast = view.forecastUsd ?? view.todayUsd;
    const end: [number, number] =
      forecast > top && burn > 0 ? [view.asOf + ((top - view.todayUsd) / burn) * HOUR, top] : [reset, forecast];
    append(
      face,
      svg("polyline", {
        class: "oc-gauge__projection",
        points: pts([[view.asOf, view.todayUsd], end]),
        fill: "none",
        stroke: token("text-2"),
        "stroke-width": 1.5,
        "stroke-dasharray": "4 3",
      }),
    );
  }

  append(
    face,
    svg("polyline", {
      class: "oc-gauge__today",
      points: pts(todayPoints(view)),
      fill: "none",
      stroke: token("running"),
      "stroke-width": 2.5,
      "stroke-linejoin": "round",
    }),
  );

  // The crossing: where the projection meets the limit, or where spend did.
  // A pause with no spend-pause time draws no crossing: any time would be invented.
  const pausedAt = view.pausedAt ? Date.parse(view.pausedAt) : NaN;
  const crossing =
    view.runway.kind === "paused"
      ? Number.isFinite(pausedAt)
        ? { at: pausedAt, word: "PAUSED" }
        : null
      : view.runway.kind === "pauses" && view.runway.at <= reset
        ? { at: view.runway.at, word: "PAUSES" }
        : null;
  if (crossing) {
    const cx = x(crossing.at);
    const marker = label(cx - 5, 188, `${crossing.word} ${clock(crossing.at)}`, LABEL_9, token("blocked"), "end");
    marker.setAttribute("class", "oc-gauge__crossing-label");
    append(
      face,
      svg("line", { x1: n(cx), y1: n(yLimit - 6), x2: n(cx), y2: Y1, stroke: token("blocked") }),
      svg("circle", { class: "oc-gauge__crossing", cx: n(cx), cy: n(yLimit), r: 4, fill: token("failed") }),
      marker,
    );
  }

  append(face, label(34, yLimit - 5, `LIMIT ${limitUsd(view.limitUsd)}`, LABEL_9, token("failed"), "start"));
  const nowY = y(view.todayUsd);
  const value = label(x(view.asOf) - 8, nowY < 150 ? nowY + 17 : nowY - 8, usd(view.todayUsd), "500 14px var(--font-mono)", color, "end");
  value.setAttribute("class", "oc-gauge__readout");
  append(face, value);
  return face;
}

// ---- The face choice -------------------------------------------------------

export type GaugeFace = "dial" | "runway";

/** The local storage key for this device's face choice. */
export const FACE_KEY = "oc.gauge.face";

type StorageLike = Pick<Storage, "getItem" | "setItem">;
const defaultStorage = (): StorageLike => window.localStorage;

/** The saved face, or Dial when nothing is saved or storage fails (private mode, blocked, absent). */
export function loadFace(storage: () => StorageLike = defaultStorage): GaugeFace {
  try {
    return storage().getItem(FACE_KEY) === "runway" ? "runway" : "dial";
  } catch {
    return "dial";
  }
}

/** Saves the face; a storage failure only means the choice isn't remembered. */
export function saveFace(face: GaugeFace, storage: () => StorageLike = defaultStorage): void {
  try {
    storage().setItem(FACE_KEY, face);
  } catch {
    // Not remembered: the next load shows Dial.
  }
}

function showFace(gauge: HTMLElement, face: GaugeFace): void {
  gauge.classList.toggle("oc-gauge--runway", face === "runway");
  for (const tab of gauge.querySelectorAll<HTMLButtonElement>(".oc-seg__key")) {
    const selected = tab.dataset.face === face;
    tab.setAttribute("aria-selected", String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
}

// ---- The gauge -------------------------------------------------------------

export type GaugeOptions = {
  /** The face to show; by default the one saved on this device. */
  face?: GaugeFace;
  storage?: () => StorageLike;
};

/** The runway line under the gauge or in the strip, colored by what it says. */
function runwayLine(view: SpendView): HTMLElement {
  const line = el("span", { class: "oc-gauge__pause" }, view.runwayLine);
  if (view.runway.kind === "paused") css(line, { color: token("failed") });
  else if (view.runway.kind !== "pauses") css(line, { color: token("text-2") });
  return line;
}

/** The desktop spend gauge: head with the Dial/Runway toggle, both faces, and the runway line. */
export function spendGauge(view: SpendView, options: GaugeOptions = {}): HTMLElement {
  const storage = options.storage ?? defaultStorage;
  const faces: Array<[GaugeFace, string]> = [
    ["dial", "Dial"],
    ["runway", "Runway"],
  ];
  const tabs = faces.map(([face, text]) => {
    const tab = el("button", { class: "oc-seg__key", attrs: { type: "button", role: "tab", "data-face": face } }, text);
    tab.addEventListener("click", () => choose(face));
    tab.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const next: GaugeFace = face === "dial" ? "runway" : "dial";
      choose(next);
      tabs.find((t) => t.dataset.face === next)?.focus();
    });
    return tab;
  });
  const gauge = el(
    "div",
    { class: "oc-gauge oc-well" },
    el(
      "div",
      { class: "oc-gauge__head" },
      apiEquivalentCap("API-EQUIVALENT / TODAY"),
      el("div", { class: "oc-seg", attrs: { role: "tablist", "aria-label": "Gauge face" } }, ...tabs),
    ),
    dialFace(view),
    runwayFace(view),
    el("div", { class: "oc-gauge__foot" }, el("span", { class: "oc-cap" }, "RUNWAY"), runwayLine(view)),
  );
  function choose(face: GaugeFace): void {
    showFace(gauge, face);
    saveFace(face, storage);
  }
  showFace(gauge, options.face ?? loadFace(storage));
  return gauge;
}

// ---- The pager strip -------------------------------------------------------

/** "burning $6.40/h · ◇ $103 by 24:00 UTC at this rate", or null without a burn rate or while paused. */
export function burnLine(view: SpendView): string | null {
  const chip = forecastChip(view);
  if (view.burnUsdPerHour === null || chip === null) return null;
  return `burning ${usd(view.burnUsdPerHour)}/h · ${chip} at this rate`;
}

/** The pager's collapsed gauge: spend and limit, a bullet bar, the runway line, the burn rate and forecast. */
export function spendStrip(view: SpendView): HTMLElement {
  const limit = view.limitUsd;
  const share = (v: number) => `${Math.round((limit > 0 ? Math.min(1, Math.max(0, v / limit)) : 1) * 1000) / 10}%`;

  const value = el("span", { class: "oc-gauge__readout" }, usd(view.todayUsd));
  css(value, {
    "font-family": "var(--font-mono)",
    "font-size": "24px",
    "font-weight": "500",
    "letter-spacing": "-.5px",
    color: token(ZONE_COLOR[view.zone]),
  });
  const of = el("span", {}, `of ${limitUsd(limit)} limit`);
  css(of, { "font-family": "var(--font-mono)", "font-size": "12px", color: token("text-2") });
  const head = el("div", {}, value, of);
  css(head, { display: "flex", "align-items": "baseline", "justify-content": "space-between" });
  const label = apiEquivalentCap("API-EQUIVALENT");
  css(label, { "align-self": "flex-start" });

  const bar = el("div", { class: "oc-bullet__bar" });
  css(bar, { "--safe": share(view.cautionUsd), "--caution": "100%", height: "14px" });
  const fill = el("div", { class: "oc-bullet__fill" });
  css(fill, { "--v": share(view.todayUsd), "--z": token(ZONE_COLOR[view.zone]) });
  append(bar, fill, el("div", { class: "oc-bullet__limit" }));

  const foot = el("div", {}, el("span", { class: "oc-cap" }, "RUNWAY"), runwayLine(view));
  css(foot, {
    display: "flex",
    "justify-content": "space-between",
    "align-items": "center",
    "padding-top": "10px",
    "border-top": "1px solid var(--seam)",
  });

  const burn = burnLine(view);
  const strip = el(
    "div",
    { class: "oc-well oc-gauge-strip", attrs: { role: "group", "aria-label": "Spend today, API-equivalent" } },
    label,
    head,
    bar,
    foot,
    burn !== null && el("span", { class: "oc-alarm__meta" }, burn),
  );
  css(strip, { padding: "14px", display: "flex", "flex-direction": "column", gap: "12px" });
  return strip;
}
