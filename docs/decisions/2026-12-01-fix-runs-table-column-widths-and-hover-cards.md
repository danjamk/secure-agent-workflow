### 2026-12-01 Restore the runs table's design column widths and float hover cards

- **Decision:** The profile column goes back to 172px and the stop column to 128px, as in the design. The issue hover card is positioned `fixed` when it opens.
- **Why:** Review found the narrower stop column let the "Hold to stop" button cover the links cell. The sideways-scrolling panel also clips absolutely positioned cards.
- **Rejected:** Padding the panel's bottom to make room for the card, which leaves empty space on every table.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Review of PR for #154
