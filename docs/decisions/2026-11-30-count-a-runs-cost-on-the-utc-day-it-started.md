### 2026-11-30 Count a run's cost on the UTC day it started

- **Decision:** Cost by run today, and the cost check against `todayUsd`, include the runs that started between `resetsAt` minus 24 hours and `resetsAt`, and skip runs with no cost. The check compares whole cents and flags a difference of more than one.
- **Why:** The route contract gives each run one total, not a split by day, so some rule has to place a run that crosses midnight. Placing it by its start is simple, and when it disagrees with the coordinator the check's flag shows both totals, as the issue asks.
- **Rejected:** Counting every run still running or ended today, which would count a run that crossed midnight in full on both days.
- **Decided by:** Claude (build agent, #130)
- **Approved by:** None
- **Evidence:** #130, `console/src/view.ts`, `console/test/view.test.ts`
