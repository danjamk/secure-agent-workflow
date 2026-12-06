### 2026-12-06 One spend gauge: the cockpit dial opens the Phase 1 view

- **Decision:** The page's only spend gauge is the cockpit dial. The dial is a button; Enter, Space or a click opens the full Phase 1 view (Dial or Runway gauge, spend by source on a combined feed, subscription, use by source, cost by run) in a panel under the band, and Escape or the button closes it. The open state is kept across refreshes and starts closed. The forecast shares one line with the runway ("$122 forecast by midnight · within limit today") and drops when the feed has no `hourly`.
- **Why:** The operator asked for one gauge (2026-12-06). An expandable panel keeps everything the Phase 1 section showed, one tap away, without a second gauge on the page.
- **Rejected:** A floating popover (focus and placement rules for little gain), and keeping the Phase 1 section collapsed under the page (still a second gauge).
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #203; `console/src/cockpit.ts`, `console/src/app.ts`; `console/test/spend-gauge.test.ts`
