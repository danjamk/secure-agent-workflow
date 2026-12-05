### 2026-12-05 Optional Phase 2 fields read as absent when null or malformed

- **Decision:** The Phase 2 fields `command`, `last24h`, `projects` and `deploy` read as absent when they are null or malformed, and never fail the feed.
- **Why:** Optional fields must never blank the page, so the new ones follow the tolerant rule `usage` and `shareToday` already use.
- **Rejected:** Failing the feed on a malformed optional field (one bad field would blank the whole page).
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #183; `console/src/api.ts`; `console/src/scope.ts`; `console/test/scope.test.ts`
