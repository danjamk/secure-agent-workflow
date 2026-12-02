# Subscription use fields are tolerant and guessed

- **Date:** 2026-12-02
- **Decision:** The console reads `usage.lastLimitHit` (`window`, `at`, `resetsAt`) and `spend.shareToday` (a list of `source` and `share`) as optional, and treats an absent, null or unrecognised shape as absent instead of failing the whole feed. Every other field stays strict. `share` is scaled by the sum, so fractions and percentages both draw right. A hit from before today's reset window reads as "No usage limits hit today". The countdown moves once a minute, with the page's minute render.
- **Why:** The issue names the fields but not their shape, and diligence-kit #214 hasn't deployed. A strict check on a guessed shape would blank the console the day the feed ships a different one. Absent fields have to work before and after #214.
- **Rejected:** A strict check, which turns any difference from the guess into a feed-lost console. A per-second countdown, which would redraw the page every second and drop the operator's focus and any open hover card.
- **Approved by:** None
