### 2026-12-01 Read a queue entry's source from the feed, or from its repo

- **Decision:** `factory.queue` entries gain an optional `source`. The Next block shows the entry's own `source` when the feed sends it. Otherwise, on a combined feed, it uses the source of any run or waiting item in the same repo, and shows none when it finds neither.
- **Why:** The issue asks Next to show each queued issue's source, but the route contract tags only waiting items and runs (ADR-013). An optional field changes nothing for feeds that don't send it, and the repo lookup covers the sources that have run something.
- **Rejected:** Leaving the source off Next. Changing the contract or ADR-013, which isn't this issue's to do. Guessing a source from the repo's name.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #152, `console/src/view.ts` (`nextView`)
