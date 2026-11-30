### 2026-11-30 Size the runway cone from the spread of today's active hours

- **Decision:** The cone is the projection plus or minus σ·√h, where σ is the sample standard deviation of full hours' spend from the first hour with spend today, and h is hours from now. The lower edge never drops below spend now.
- **Why:** Spend over h independent hours varies by σ√h, and the night's empty hours before the first run aren't burn-rate variance. Spend can't go down, so the lower edge stops at spend now.
- **Rejected:** A fixed percentage band, which says nothing about how steady today's burn has been.
- **Decided by:** Claude (build agent, #132)
- **Approved by:** None
- **Evidence:** #132, `console/src/gauge.ts` (`hourlySpread`), `console/test/gauge.test.ts`
