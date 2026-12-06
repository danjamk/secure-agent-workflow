### 2026-12-06 Update all gives up on a row that stays deploying

- **Decision:** Update all counts feed reads from the moment it asks for a row. If that row is still `deploying` after `MAX_POLLS` reads, Update all ends, says which row it stopped at, and the keys work again. The row stays as the feed shows it.
- **Why:** A deployer stuck at a step would otherwise leave "Updating…" up and every key dead until the page was reloaded. A single request already stops waiting at `MAX_POLLS`; the batch now has the same cap per row.
- **Rejected:** A cancel button (more to build for a rare case), and waiting without limit.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #189 review; `console/src/deploy.ts`; `console/test/deploy.test.ts` (Update all)
