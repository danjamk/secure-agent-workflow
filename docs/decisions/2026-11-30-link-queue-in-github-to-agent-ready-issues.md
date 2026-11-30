### 2026-11-30 Link Queue in GitHub to agent:ready issues

- **Decision:** The paused-queue alarm card's "Queue in GitHub" opens GitHub's issue search for open issues labeled `agent:ready`, across the operator's repos, unless the caller passes another GitHub URL.
- **Why:** `phase-1.md` asks for "the queue in GitHub", but the route contract carries no queue URL, and the card's view model has only the count and the reset time. `agent:ready` is the label issues wait under before dispatch.
- **Rejected:** Leaving the link out until the contract has a URL; the design shows the key on every paused card.
- **Decided by:** Claude (build agent, #131)
- **Approved by:** None
- **Evidence:** #131, `console/design/screens/phase-1.md` (Waiting on you), `console/src/components.ts` (`QUEUE_URL`)
