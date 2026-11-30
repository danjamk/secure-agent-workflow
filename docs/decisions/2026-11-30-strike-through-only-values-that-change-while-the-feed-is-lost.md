### 2026-11-30 Strike through only values that change while the feed is lost

- **Decision:** While the feed is lost, the header's slots and merged-today figures and each running row's elapsed time and cost are struck through; a running row's elapsed time stops at the last fresh data. Finished runs' values stay plain, since they can't change. Waiting cards, the runs panel, the cost panel and the gauge get `oc-degraded`. The feed-lost note says "Stop still works" only when the feed has the stop route.
- **Why:** `phase-1.md` says "values that may be stale are struck through" without listing them, and the feed-lost artboard strikes the slots. A snapshot feed has no stop route (ADR-012), so saying Stop works there would be false.
- **Decided by:** Claude (build agent, #133)
- **Approved by:** None
- **Evidence:** #133, `console/design/reference/desktop-states.dc.html`, `console/test/app.test.ts` (feed lost)
