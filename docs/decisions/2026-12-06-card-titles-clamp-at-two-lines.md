### 2026-12-06 Card titles clamp at two lines, and the merge card's tier and checks move to line 3

- **Decision:** Console card titles wrap and clamp at two lines (set through the CSSOM, since `console/design/` is off limits). The reference is a repo span, which alone takes the ellipsis, and a non-shrinking number span. A merge card's tier and check counts go in the line-3 row. A PR that closes an issue reads `PR #n · #m`.
- **Why:** On touch devices a one-line ellipsis hides the number and details with no hover to reveal them.
- **Rejected:** Editing `design/components.css` (not allowed in this wave); adding a "more" toggle for titles (two lines show nearly all of them, and no `title` tooltip is used).
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #213
