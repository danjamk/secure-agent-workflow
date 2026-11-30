### 2026-11-29 Fill the console fixtures where spec 0002 is silent

- **Decision:** The fixtures take titles from the design's reference screens and invent the rest: run costs that sum to the day's $41.20, an hourly series ending with $6.40 in the 13:00 UTC hour, PR numbers, #43 and #44 queued behind #42, and `reference-build` for the reference build's repo. The failed item is #46, as the issue says, though the design shows #52. Each state is one file holding all three routes' answers.
- **Why:** The issue fixes the issue numbers, states, spend and slots, and nothing else. Per-run costs that sum to the day's spend keep W1-2's cost check from flagging the example; the design's own per-run costs don't add up to $41.20 for seven runs. With the 13:00 hour at $6.40, W1-2's forecast comes out at $103 and a pause at 19:37 UTC, matching its acceptance.
- **Rejected:** The design's per-run costs; one file per route per state.
- **Decided by:** Claude (build agent, #129)
- **Approved by:** None
- **Evidence:** #129, spec 0002 (Example data), `console/design/reference/desktop.dc.html`, `console/test/fixtures/README.md`
