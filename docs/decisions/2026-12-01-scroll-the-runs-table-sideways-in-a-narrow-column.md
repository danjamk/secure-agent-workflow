### 2026-12-01 Scroll the runs table sideways in a narrow column

- **Decision:** The runs table keeps a 160px minimum for the title column and scrolls sideways when its column is narrower than the table, instead of letting the flexible title column shrink to nothing.
- **Why:** At 1280px the runs column is about 464px, less than the fixed columns, so the title collapsed to zero width and its header drew over "ELAPSED". Under 760px the page is the pager, which has no header row.
- **Rejected:** Dropping columns at narrow widths, which needs a width query the console doesn't have. Without a browser in the sandbox, the test checks a column-width model, not rendered boxes.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #154
