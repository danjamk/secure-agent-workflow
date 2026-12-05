### 2026-12-05 History tiles chart the last 14 days whatever the range

- **Decision:** On History the range control (7, 30, 90 days) sets each tile's headline and comparison; the mini chart always shows the last 14 days.
- **Why:** The brief asks for a 14-day chart and a 7, 30 or 90-day range. A fixed chart keeps its shape comparable when the range changes.
- **Rejected:** Charting the whole selected range (90 bars in a tile is unreadable).
- **Decided by:** Claude
- **Approved by:** danjamk, replied "push... I like it all" in the working session
- **Evidence:** Issue #182; `console/design/components/TrendTile.md`
