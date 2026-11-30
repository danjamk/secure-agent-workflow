### 2026-11-30 Time a lost feed from the oldest generatedAt

- **Decision:** The feed state takes the `generatedAt` of each route's latest response and goes by the oldest. The last fresh data is the earlier of that and the last successful fetch, and the lost chip counts from it. Before the first successful fetch the feed is "connecting", and lost after 30 seconds. Lost starts at exactly 30 seconds without a fetch, and at more than 3 minutes of age.
- **Why:** One stale route means the screen shows stale data. The banner says "Showing the last update from 09:43", which is when the data was made, not when it was fetched; taking the earlier of the two also covers a host clock running ahead of the browser's.
- **Decided by:** Claude (build agent, #130)
- **Approved by:** None
- **Evidence:** #130, ADR-012, `console/design/screens/phase-1.md` (Feed lost), `console/test/view.test.ts`
