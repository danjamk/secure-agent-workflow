### 2026-12-02 Two columns at tablet widths

- **Decision:** The control room has three columns from 1280px wide, and two from 760px to 1280px: Waiting on you with Spend today under it (shares 2:3, Waiting never under 300px), and the runs column beside them. The shell picks the columns with a `(min-width: 1280px)` media query beside the pager's, and re-renders when either changes. The test resolves the grid's tracks to boxes in code, because happy-dom has no layout engine.
- **Why:** Three columns need 400 + 320 + gaps and margins, 816px, before the runs column gets any width. At 768 to 1194px the runs column came out at nothing or a sliver and overlapped Spend. 1280px leaves the runs column 464px, where its table scrolls sideways as it does now.
- **Rejected:** Spend below both columns, which leaves the left column short and the runs column's table far from the top. A CSS-only media query, which the test couldn't check without a browser. Changing `.oc-gauge`'s 300px in `components.css`: the spend section already sets the gauge to the column's width and its face scales, and that file is outside tier 1.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #164
