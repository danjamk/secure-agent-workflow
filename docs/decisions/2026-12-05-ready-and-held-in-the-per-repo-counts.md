### 2026-12-05 Ready and held in the per-repo counts

- **Decision:** In the per-repo counts, a queued issue is "ready" when it has no reason or only the `slot` reason, and "held" when it has any other reason.
- **Why:** The issue named ready and held but gave no definition of "held". A slot wait clears by itself, so it still counts as ready; any other reason needs someone to act.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #183; `console/src/api.ts`; `console/src/scope.ts`; `console/test/scope.test.ts`
