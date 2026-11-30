### 2026-11-30 Render the factory's pause as a queue alarm card

- **Decision:** W1-2's `paused` card renders like the queue-paused card (`QUEUE` tag, blocked edge, Queue in GitHub), with the kind "paused for spend", "paused by @login" or "paused at the usage limit", the issues queued, the operator's note and the time it lasts until.
- **Why:** The issue lists four card kinds, but W1-2's view model emits a fifth when the feed reports a pause (ADR-012, ADR-013), and the snapshot feed reports one today. The design has no Pause screen yet (console-phase-1.md, Gaps), so this reuses the existing alert pattern with the least new copy.
- **Rejected:** Not rendering it, which would leave an operator pause off Waiting on you.
- **Decided by:** Claude (build agent, #131)
- **Approved by:** None
- **Evidence:** #131, `console/src/view.ts` (`WaitingCard`), `console/test/fixtures/paused-operator.json`
