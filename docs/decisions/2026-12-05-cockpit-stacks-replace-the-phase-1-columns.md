### 2026-12-05 Cockpit stacks replace the Phase 1 columns

- **Decision:** Under the cockpit band the page shows the three Phase 2 stacks (Waiting on you, Running, Recent), then the sources and the Spend today detail. The Phase 1 Waiting alarm cards, Now, Next and the runs table are no longer drawn. The breakpoints are the design's: tabs under 700px, two columns under 1100px, three from 1100px. Stop's log and error lines, and "Stopped by", moved onto the cards. The sources panel and the Spend today detail (subscription block, use by source) stay below the stacks, because the design doesn't say where they go and dropping them would remove controls and figures the operator uses.
- **Why:** The plan's C-5 asks for three columns and tabs, and the cards from C-3 and C-4 are shorter than the Phase 1 rows they replace. Keeping both would show every run twice.
- **Rejected:** Keeping Now, Next and the runs table beside the stacks (duplicates the cards). Removing the sources and Spend detail (loses pause, resume and Check now, and the subscription figures).
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #187, `docs/plans/console-phase-2.md` C-5, `console/design/screens/phase-2.md` section 4
