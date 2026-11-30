### 2026-11-30 Hide the forecast while paused for spend

- **Decision:** While the queue is paused for spend, the gauge shows no forecast pointer, chip, projection or cone, and the pager strip drops its burn line. The Runway face marks the pause at `pause.since` ("PAUSED 19:37").
- **Why:** Nothing new starts until the reset, so a forecast from the last hour's rate would project spend that can't happen. The desktop-states reference shows the paused Runway face without a projection.
- **Decided by:** Claude (build agent, #132)
- **Approved by:** None
- **Evidence:** #132, `console/design/reference/desktop-states.dc.html`, `console/test/gauge.test.ts`
