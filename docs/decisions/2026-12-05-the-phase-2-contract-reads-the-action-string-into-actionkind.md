### 2026-12-05 The Phase 2 contract reads the action string into `actionKind`

- **Decision:** On a waiting item, a string `action` ("merge", "hands_on", …) is read into `actionKind`, and an object `action` (diligence-kit 216's verb, text and then) stays in `action`. A string the console doesn't know reads as absent, and `actionOf` then derives the type from the kind: approval → merge, blocked → answer, failed → unstick.
- **Why:** The plan's `action` and kit 216's `action` share a key on the same item, one a string and one an object, so both have to parse.
- **Rejected:** Renaming the object in `action` (it would break the primary button's verb on feeds that send it). Failing the whole feed on an unknown action (an older console would go blank when a feed adds a type).
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #183; `console/src/api.ts`; `console/src/scope.ts`; `console/test/scope.test.ts`
