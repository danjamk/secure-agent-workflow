### 2026-12-05 The history range ends on the later of the newest row's day and yesterday

- **Decision:** The 7, 30 and 90-day range ends on the later of the newest row's day and this machine's local date minus one day. With no rows it ends on this machine's local date. A null `startToMergeMedianSec` or `waitMedianSec` counts as sent with no value, so the tile shows "—"; only an absent field reads "Not available yet".
- **Why:** The feed's days are the host's local dates and the browser can't know the host's zone. Taking the later of the local date and the newest row added an empty day when the browser was ahead of the host, which skewed every average. A feed that sends null on days with no merges would otherwise look like one that doesn't send the field.
- **Why (review fix):** Rows come from run records, so a day with no runs has no row. Ending on the newest row alone pinned the range to the last day with runs after a pause, so the headline figures came from an old window and the empty message never showed. A zone gap is under a day, so local date minus one is a day the host has started.
- **Rejected:** Ending on the newest row alone. Ending on the browser's local date, which cuts off a host that is ahead. Using `generatedAt`'s UTC date, which is the wrong day for the host's evening. Treating null as absent.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #188, PR #192, review findings on the PR, `console/src/history-model.ts`, `console/src/api.ts`
