### 2026-12-05 History rows gain optional fields for the new tiles

- **Decision:** The console reads five optional fields on each `api/history` row: `repo`, `firstPassMerged`, `startToMergeMedianSec`, `waitMedianSec` and `waitTotalSec`. A malformed one reads as absent. A tile whose field the feed doesn't send says "Not available yet", the same as the waiting tile the issue names.
- **Why:** The route contract has per-day runs, merges and cost only. Devbox #94 adds waiting time but doesn't name its fields, and nothing defines start to merge or first-pass merges, so the console needed a shape to build against. Seconds and a per-repo row are what the plan's D-2 describes.
- **Rejected:** Deriving the missing figures from `api/runs`, which keeps 24 hours; and failing the page when a field is missing.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #188, PR #192, `docs/plans/console-phase-2.md` (D-2), devbox #94. If the feed names the fields otherwise, only `api.ts`'s `historyRow` changes.
