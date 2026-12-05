### 2026-12-05 Scope chips fall back to the feed's repos

- **Decision:** Without `projects`, the scope chips are one per repo the feed mentions, and none when there's only one repo. Scoping cuts the waiting items, runs, queue and milestones, and leaves spend, slots and pause as the factory's.
- **Why:** Every feed must still scope, including ones without `projects`. Spend, slots and pause belong to the factory, not to a repo.
- **Rejected:** Scoping spend and slots (they aren't a repo's).
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #183; `console/src/api.ts`; `console/src/scope.ts`; `console/test/scope.test.ts`
