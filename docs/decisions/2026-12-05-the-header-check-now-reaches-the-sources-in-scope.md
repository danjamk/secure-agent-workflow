### 2026-12-05 The header's Check now reaches the sources in scope

- **Decision:** The header's Check now sends one `POST api/check` for each source in the chosen scope that has `controls.check` true. Under All that's every such source. Under a project it's the sources that tag a waiting item, run or queue entry in the project's repos. It is hidden with none. The per-source buttons on the source panels stay.
- **Why:** Projects name repos, not sources, so the feed's own tags are the only link between them. The source panels' buttons are Phase 1's and have tests; the layout wave (C-5) decides whether they stay.
- **Rejected:** Matching a project key to a source name, which nothing promises. Removing the panel buttons now, which is C-5's layout work.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #184; `console/src/cockpit.ts` (`checkPanels`); `console/src/check.ts`; `console/test/cockpit.test.ts`
