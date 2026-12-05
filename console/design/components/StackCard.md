# StackCard

The short card in the three Phase 2 stacks: Waiting on you, Running, Recent. Replaces `AlarmCard` and the run rows on the Phase 2 page.

## Parts

- `oc-card`: a panel in a two-column grid. Left: `__l1`, `__l2`, and `__l3` or `oc-budget`. Right: `__side`, spanning the rows.
- `__l1`: mono line. Leading mark (action label, dot or badge), the reference as `oc-issue`, then `__age`. The reference truncates; the mark and age never do.
- `__l2`: one line of sans text, truncated.
- `__l3`: mono meta in `text-3`.
- `__side`: `__time` and the control (`__go` key, `oc-copy`, or `oc-stop`).

## Variants

- `oc-card--waiting`: the 4px `needs` edge. Every waiting card has it.
- Running: `oc-dot` in line 1, `oc-budget` (3px bar; `oc-budget--high` from 80%) in line 3, elapsed and Stop on the side.
- `oc-card--recent`: tighter padding, an `oc-badge` (`--merged`, `--sent`, `--failed`, `--deployed`, `--rolledback`), no control.

## Rules

- At least 44px high. Controls are 32px on desktop and 44px under 1100px or on a coarse pointer.
- Two lines for waiting cards, three for running and recent. Detail lives behind the link.
- Stop keeps every Phase 1 rule (`Stop`).

## Stack layout

`oc-stacks` holds three `oc-stackcol` (`data-tab` = waiting, running, recent). Three columns from 1100px, two from 700px (waiting spans both rows), and under 700px one column at a time under `oc-tabs`: three `oc-tab` with `aria-selected`, 44px, sticky. The active column has `data-active`. Waiting's count (`oc-tab__n--needs`) carries the yellow square when above zero.
