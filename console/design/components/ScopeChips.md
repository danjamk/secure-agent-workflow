# ScopeChips

A row of chips, one per project, that sets the scope of the whole page. Phase 2.

## Parts

- `oc-scope`: the row. Scrolls sideways when it overflows; no scrollbar.
- `oc-scope__chip`: a button with `aria-pressed`. Selected: key gradient and `shadow-key`. Unselected: outlined in `seam`, `text-2` label.
- `oc-scope__n`: the chip's waiting count, after a yellow `needs` square. Only when the count is above zero.

## Rules

- "All" is first. Then `factory.projects` in feed order, else one chip per repo (`scopeChips`).
- The waiting count shows on every chip, selected or not, so work waiting in another project is never hidden by the filter.
- 32px high on desktop, 44px under 1100px and on coarse pointers.
- The selection is remembered per device; a key the feed no longer has falls back to All (`chipFor`).

The consumer provides the chips, the selected key and each chip's waiting count.
