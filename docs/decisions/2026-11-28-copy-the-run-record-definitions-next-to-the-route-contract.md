### 2026-11-28 Copy the run-record definitions next to the route contract

- **Decision:** The console plan gains a History records section after the route contract: `run-record/1`, `pr-outcome/1` and `control/1`, with their rules and the measures computed from them, copied field for field from claude-shared's run-record standard. A Gaps line says the orchestrator doesn't write them yet.
- **Why:** The code in this public repo will read these records, so it needs the definitions here. The standard names this as its one sanctioned copy, and a change starts in the standard.
- **Rejected:** Linking to the standard instead, which a reader of this public repo can't open.
- **Decided by:** danjamk, in the run-record standard of 2026-11-25 and in #123 (history records)
- **Approved by:** danjamk, by filing #123 with these record kinds and fields
- **Evidence:** `docs/plans/console-phase-1.md` (History records, Gaps), #123
