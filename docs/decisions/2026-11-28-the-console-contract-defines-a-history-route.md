### 2026-11-28 The console contract defines a history route

- **Decision:** The route contract gains an optional `GET api/history`, returning one row per source per day (runs, cost, interrupted, failed, merged, cost per merged PR), and W1-8's MCP server gains a `history` tool that reads it. Feeds that keep no history return 404.
- **Why:** A local host's aggregator already serves history aggregates (ADR-013), and the MCP server is how the operator reads them before any history screen exists. Without a contract entry, W1-8 had no shape to build against.
- **Rejected:** Leaving history out of Phase 1 until a Metrics tab, which would leave the aggregates unreadable except by curl.
- **Decided by:** Claude proposed, danjamk chose
- **Approved by:** None
- **Evidence:** ADR-013, #123 (history records), `docs/plans/console-phase-1.md` (route contract, W1-8)
