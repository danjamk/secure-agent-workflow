# TrendTile

A History tile: one measure, its headline for the selected range, a comparison and a 14-day mini chart. Phase 2.

## Parts

- `oc-trends`: the grid (three columns, two from 700 to 1099px, one under 700px).
- `oc-trend` panel: `__head` (engraved label and `__delta`), `__val` (`__n` at 30px mono, `__unit`), an SVG chart, `__axis`.
- Chart marks: `.bar` (`text-3`), `.bar--last` (today, `text-1`), `.bar--fail` (stacked failures, `failed`), `.line` (`text-2`), `.area`, `.dot` (today), `.base`.

## Rules

- The headline and the comparison follow the range control (7, 30 or 90 days). The chart is always the last 14 days.
- Neutral colours only. No yellow: History informs and never signals "needs me now".
- Comparisons are words and arrows (`▲ 18% vs prior 30 d`), not colour.
- A measure the feed doesn't send: "Not in this feed", no chart.

The consumer provides the headline, the comparison and 14 daily values.
