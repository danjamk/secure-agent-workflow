### 2027-01-01 Work done figures come from the history route

- **Decision:** Today, 7 days and 30 days are all counted from `/api/history` rows, not from `last24h`.
- **Why:** One source means the three periods count the same way, and today lines up with the spend day on the host.
- **Rejected:** `last24h` for the first period, which is a rolling window and would disagree with the spend dial.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** #223; `console/design/screens/phase-3.md`; `docs/plans/console-phase-3.md`
