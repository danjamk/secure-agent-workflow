### 2026-12-05 PLAN cards open the issue until the feed names a milestone

- **Decision:** A PLAN waiting card's primary control is Open issue, linking to the item's issue. The design's "Open milestone" waits for a milestone link in the feed.
- **Why:** A waiting item carries no milestone URL, and the issue's task list names only Open PR, Reply and Open issue. The console shouldn't guess a GitHub URL.
- **Rejected:** Building a milestone URL from the repo and a milestone name the feed doesn't send.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #185; `console/design/screens/phase-2.md` (card actions table); `console/src/waiting.ts`
