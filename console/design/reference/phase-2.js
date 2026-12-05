// Artboard helpers for the Phase 2 references. Not console code: the build draws these from the feed.
// ?theme=light|dark picks the theme; ?tab=waiting|running|recent picks the phone tab.
(() => {
  const q = new URLSearchParams(location.search);
  document.documentElement.dataset.theme = q.get("theme") === "light" ? "light" : "dark";

  const NS = "http://www.w3.org/2000/svg";
  const el = (name, attrs) => {
    const n = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    return n;
  };

  // Spend dial: a 240° arc. data-spend, data-limit, data-near (fraction where the near-limit band starts), data-forecast.
  const polar = (cx, cy, r, deg) => [cx + r * Math.cos(((deg - 90) * Math.PI) / 180), cy + r * Math.sin(((deg - 90) * Math.PI) / 180)];
  const arc = (cx, cy, r, a0, a1) => {
    const [x0, y0] = polar(cx, cy, r, a0), [x1, y1] = polar(cx, cy, r, a1);
    return `M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  };
  function dial(svg) {
    const spend = +svg.dataset.spend, limit = +svg.dataset.limit, near = +svg.dataset.near, forecast = +svg.dataset.forecast;
    const A0 = -120, A1 = 120, at = (f) => A0 + (A1 - A0) * Math.min(Math.max(f, 0), 1.04);
    const cx = 100, cy = 92, r = 74;
    svg.setAttribute("viewBox", "0 0 200 150");
    svg.append(el("path", { class: "track", d: arc(cx, cy, r, A0, A1) }));
    svg.append(el("path", { class: "near", d: arc(cx, cy, r + 9, at(near), A1) }));
    const f = spend / limit;
    svg.append(el("path", { class: "fill" + (f >= near ? " fill--near" : ""), d: arc(cx, cy, r, A0, at(f)) }));
    const [lx0, ly0] = polar(cx, cy, r - 8, A1), [lx1, ly1] = polar(cx, cy, r + 13, A1);
    svg.append(el("line", { class: "limit", x1: lx0, y1: ly0, x2: lx1, y2: ly1 }));
    // Forecast: a hollow marker on the outer rim
    const [fx, fy] = polar(cx, cy, r + 9, at(forecast / limit));
    svg.append(el("circle", { class: "forecast", cx: fx, cy: fy, r: 4 }));
    const val = el("text", { class: "val", x: cx, y: cy + 4, "text-anchor": "middle" });
    val.textContent = "$" + spend.toFixed(2);
    const sub = el("text", { class: "sub", x: cx, y: cy + 22, "text-anchor": "middle" });
    sub.textContent = "OF $" + limit + " LIMIT";
    svg.append(val, sub);
  }

  // Trend charts: data-bars="1,2,3" (optional data-fail="0,1,0") or data-line="…".
  function trend(svg) {
    const W = 280, H = 64;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("preserveAspectRatio", "none");
    svg.append(el("line", { class: "base", x1: 0, y1: H - 0.5, x2: W, y2: H - 0.5 }));
    if (svg.dataset.bars) {
      const v = svg.dataset.bars.split(",").map(Number), fail = (svg.dataset.fail || "").split(",").map(Number);
      const max = Math.max(...v.map((x, i) => x + (fail[i] || 0))), bw = W / v.length;
      v.forEach((x, i) => {
        const h = (x / max) * (H - 4), hf = ((fail[i] || 0) / max) * (H - 4);
        svg.append(el("rect", { class: "bar" + (i === v.length - 1 ? " bar--last" : ""), x: i * bw + 2, y: H - h, width: bw - 4, height: h, rx: 1 }));
        if (hf) svg.append(el("rect", { class: "bar bar--fail", x: i * bw + 2, y: H - h - hf - 1, width: bw - 4, height: hf, rx: 1 }));
      });
    } else {
      const v = svg.dataset.line.split(",").map(Number), lo = Math.min(...v) * 0.8, hi = Math.max(...v) * 1.05;
      const pts = v.map((x, i) => [(i / (v.length - 1)) * W, H - ((x - lo) / (hi - lo)) * (H - 6) - 2]);
      const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
      svg.append(el("path", { class: "area", d: d + ` L${W} ${H} L0 ${H} Z` }));
      svg.append(el("path", { class: "line", d, "vector-effect": "non-scaling-stroke" }));
      const [x, y] = pts[pts.length - 1];
      svg.append(el("circle", { class: "dot", cx: x, cy: y, r: 2.5 }));
    }
  }

  addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("svg[data-spend]").forEach(dial);
    document.querySelectorAll(".oc-trend svg").forEach(trend);
    const tab = q.get("tab") || "waiting";
    document.querySelectorAll(".oc-stackcol").forEach((c) => c.toggleAttribute("data-active", c.dataset.tab === tab));
    document.querySelectorAll(".oc-tab").forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === tab)));
  });
})();
