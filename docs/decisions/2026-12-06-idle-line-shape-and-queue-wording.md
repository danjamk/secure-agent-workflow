### 2026-12-06 The idle line reads `sources[].idle` as `{reason, detail}`, and the queue panel words its own holds

- **Decision:** `sources[].idle` is read as optional `{ reason, detail }` strings and `dormant` as an optional boolean, both tolerant: a missing or odd value reads as absent. The line is "Idle: <reason with underscores as spaces> (<detail>)", and nothing when `dormant` is true or `idle` is absent. The queue panel words holds with its own `holdText` ("blocked by #270", "area lock: dispatch", "waiting for a slot"), leaving the existing `reasonText` for the Next section.
- **Why:** The issue names the fields but not their shape, and any reason code renders readably without the console having to know every code. Changing `reasonText` would change the Next section, which is outside this issue.
- **Rejected:** A fixed list of idle reasons (a new code from the feed would fail to render); reusing `reasonText` (different wording from the issue's examples).
- **Decided by:** Claude, building #204
- **Approved by:** None
- **Evidence:** Issue #204, `console/src/view.ts`, `console/test/queue-idle.test.ts`
