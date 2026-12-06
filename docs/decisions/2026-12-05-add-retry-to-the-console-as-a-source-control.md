### 2026-12-05 Add Retry to the console as a source control

- **Decision:** A waiting card whose `action.verb` is `retry` gets a press-and-hold Retry button, shown only when its source sets `controls.retry`. It posts `api/retry {source, pr}` and shows "retrying" until the PR leaves the waiting list or comes back. Merge and Close stay links to the PR on GitHub. The plan gains the contract fields and C-8.
- **Why:** Sending a reviewed PR back to its agent with the review's findings is the common response, and the source already has what it needs to do it. Like Pause and Resume, the console only asks, and the source checks who asked and does the work.
- **Rejected:** A link out for Retry too, which leaves the operator doing by hand what the source can do on request.
- **Decided by:** danjamk
- **Approved by:** danjamk, asked for it in the working session ("Console: a Retry button on action.verb: \"retry\" cards")
- **Evidence:** `docs/plans/console-phase-2.md` (decisions, contract, C-8, Gaps), ADR-013, devbox #108
