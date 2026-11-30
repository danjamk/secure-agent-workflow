### 2026-11-30 Forecast spend from the data's own time

- **Decision:** The burn rate is the spend in the last full UTC hour before the factory response's `generatedAt` (the 13:00 hour at 14:20), and the forecast runs from `generatedAt` to `spend.resetsAt`. An hour missing from `hourly` inside today counts as $0; before 01:00 UTC, or with `hourly` null, there's no burn rate and the runway reads "no burn rate yet". The pause time is fixed by the data; only the time left counts down from the viewer's clock.
- **Why:** `todayUsd` is as of `generatedAt`, so projecting from the viewer's clock would double-count the minutes between them. The hour before 00:00 belongs to yesterday's total (ADR-005), so it can't stand for today's rate. The issue doesn't say what the runway shows without a rate.
- **Rejected:** The latest entry in `hourly`, which is the hour still under way; yesterday's last hour as the rate just after midnight.
- **Decided by:** Claude (build agent, #130)
- **Approved by:** None
- **Evidence:** #130, ADR-005, `console/src/view.ts`, `console/test/view.test.ts`
