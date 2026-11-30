### 2026-11-30 Re-render the console only when something it shows changes

- **Decision:** The app shell fetches every 15 seconds and checks the feed every second, but rebuilds the page only when the data, the layout, the feed state or the minute changes. Between those it only updates the "FEED LOST 00:14" chip, and after a rebuild it puts focus back on the control at the same position.
- **Why:** A rebuild every second, or on every identical fetch, would close an open hover card and drop keyboard focus while the operator is reading or about to hold Stop.
- **Rejected:** Rebuilding on every tick, which is simpler but makes hover and focus unusable; diffing the DOM, which needs a dependency or much more code.
- **Decided by:** Claude (build agent, #133)
- **Approved by:** None
- **Evidence:** #133, `console/test/app.test.ts` (the app shell)
