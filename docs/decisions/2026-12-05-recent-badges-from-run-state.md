### 2026-12-05 Recent badges come from the run's state

- **Decision:** On a Recent card, a merged run reads MERGED, a failed or stopped run reads FAILED, and a run that ended in any other state (blocked, in review) reads SENT BACK. Queued and waiting runs haven't started, so they stay out of Recent. A deploy record is a deploy component with a time that is current (DEPLOYED) or rolled back (ROLLED BACK). Running cards read `run.stage` when the feed sends it, else the run state.
- **Why:** The feed has no outcome field, and the design lists five badges. Mapping from state needs no new feed field and keeps every Phase 2 field optional.
- **Rejected:** A sixth STOPPED badge, which the design doesn't have; a new `outcome` field, which is a feed change outside this wave.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #186; `console/design/screens/phase-2.md`
