### 2026-12-05 The history range ends on the newest row's day

- **Decision:** The 7, 30 and 90-day range ends on the newest row's day. With no rows it ends on this machine's local date. A null `startToMergeMedianSec` or `waitMedianSec` counts as sent with no value, so the tile shows "—"; only an absent field reads "Not available yet".
- **Why:** The feed's days are the host's local dates and the browser can't know the host's zone. Taking the later of the local date and the newest row added an empty day when the browser was ahead of the host, which skewed every average. A feed that sends null on days with no merges would otherwise look like one that doesn't send the field.
- **Rejected:** Ending on the browser's local date, which cuts off a host that is ahead. Using `generatedAt`'s UTC date, which is the wrong day for the host's evening. Treating null as absent.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #188, PR #192, review findings on the PR, `console/src/history-model.ts`, `console/src/api.ts`
