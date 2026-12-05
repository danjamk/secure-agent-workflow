### 2026-12-05 `factory.version` is read as a non-empty string

- **Decision:** `factory.version` is read as a non-empty string; anything else reads as absent.
- **Why:** The issue gave no shape for `factory.version`. A plain string is the smallest reading and can change later without a contract break.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #183; `console/src/api.ts`; `console/src/scope.ts`; `console/test/scope.test.ts`
