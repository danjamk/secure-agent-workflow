### 2026-11-30 Badge a queued issue with the factory-wide reason first

- **Decision:** An issue token shows one wait reason badge, picked in this order: paused, spend, blocker, area lock, slot, other. The hover card lists every reason.
- **Why:** The IssueToken spec asks for one primary reason without naming it. A pause or the spend limit is why nothing starts now, and `phase-1.md` has queued issues carry the `spend` reason when the queue is paused for spend, though the feed lists the blocker first.
- **Rejected:** The feed's first reason, which would show "blocker" on a spend pause.
- **Decided by:** Claude (build agent, #131)
- **Approved by:** None
- **Evidence:** #131, `console/design/components/IssueToken.md`, `console/test/components.test.ts`
