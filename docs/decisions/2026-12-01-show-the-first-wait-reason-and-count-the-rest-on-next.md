### 2026-12-01 Show the first wait reason and count the rest on Next

- **Decision:** Each Next row shows the first reason in the feed's order, in plain words, with "+ N more" when there are others. A paused source on a combined feed shows as one line under "Nothing running", named; a single-source feed's `pause` shows as "Queue paused …".
- **Why:** The issue says "its first reason". The feed's order is the dispatcher's own, and the hover card on the issue token lists every reason. The row carries no reason badge, which would pick its own primary reason by a different order. Spec 0002 asks for one primary reason with the rest on detail.
- **Rejected:** Ordering by the hover card's `primaryReason` (factory-wide first), which would show "daily spend cap" before "waiting for #158" and differ from the issue's wording. A new component for the blocks: the design system has what they need.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #152, `console/src/view.ts` (`reasonText`, `nowView`)
