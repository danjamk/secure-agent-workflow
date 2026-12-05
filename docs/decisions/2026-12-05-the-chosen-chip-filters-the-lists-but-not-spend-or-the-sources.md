### 2026-12-05 The chosen chip filters the lists, but not spend or the sources

- **Decision:** The chip filters the band's work panel and the Waiting, Now, Next and Runs sections. The spend dial, the Spend today column, the source panels and the last 24 hours stay the factory's.
- **Why:** Spend, slots and pause aren't a repo's (decision of 2026-12-05, scope chips). `last24h` arrives as one factory-wide figure, and the cost-by-run list would otherwise disagree with the gauge.
- **Rejected:** Scoping the last 24 hours from `sources[].last24h`, which only works when a project is exactly one source. Filtering the source panels, which are about queues rather than repos.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #184; `console/src/app.ts`; `console/test/cockpit.test.ts`
