### 2026-12-05 The History link is a relative page with a query

- **Decision:** The cockpit's History links go to `history.html`, relative to the page, with `scope` (left out for All) and `repo` in the query string. A repo's row in the work panel is an anchor, not a button.
- **Why:** The history page is C-6's and has no address yet. A relative URL keeps one build working at `/` and under a source's path (ADR-012), and a plain link works without script and can be opened in a new tab.
- **Rejected:** A hash route (`#history`), which needs the shell to switch pages. A button with a click handler, which hides where it goes.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #184; `console/src/cockpit.ts` (`historyHref`); `console/test/cockpit.test.ts`
