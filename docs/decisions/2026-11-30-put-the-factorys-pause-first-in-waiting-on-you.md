### 2026-11-30 Put the factory's pause first in Waiting on you

- **Decision:** The pause item, or the queue-paused item when there's no `pause`, comes before the blocked, approval and failed items. The pause item carries `queuedBehindSpend` for a spend pause and `queued` for the others. The queue-paused item has no `since`, because nothing in `spend` says when the pause began.
- **Why:** The design's control room states show "paused for spend" at the top of the column, and a pause stops every run, so it outranks any one item.
- **Decided by:** Claude (build agent, #130)
- **Approved by:** None
- **Evidence:** #130, `console/design/reference/desktop-states.dc.html`, `console/design/screens/phase-1.md`
