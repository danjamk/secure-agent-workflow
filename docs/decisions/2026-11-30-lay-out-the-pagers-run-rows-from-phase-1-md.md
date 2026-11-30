### 2026-11-30 Lay out the pager's run rows from phase-1.md

- **Decision:** Running rows expand (state and issue with elapsed and cost; title; "profile · model · budget 61%", with "escalated → " before an escalated run's profile; PR or Issue and Log links; Hold to stop at 44px). Every other row stays on one line, with who stopped it and when in place of the cost. A stopping or stopped run shows its stop log under the row, as on desktop. The pager shows the same first 10 runs and "N more today" as desktop. The stopped row has no "PR comment ↗" link.
- **Why:** The issue says running rows expand and others take one line; `phase-1.md` says "budget use", which is what `budgetUsedPct` holds, so the line reads "budget" rather than the artboard's "tokens". The route contract has no URL for the orchestrator's stop comment, so there's nothing safe to link.
- **Rejected:** Expanding stopped rows as in the feed-lost artboard, which the issue's "other rows on one line" rules out; linking the PR as the stop comment.
- **Decided by:** Claude (build agent, #134)
- **Approved by:** None
- **Evidence:** #134, `console/design/screens/phase-1.md` (Pager row), `console/design/reference/pager.dc.html`, `pager-states.dc.html`
