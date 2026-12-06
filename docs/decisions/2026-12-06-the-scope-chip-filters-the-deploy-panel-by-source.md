### 2026-12-06 The scope chip filters the Deploy panel by source

- **Decision:** With a project chip chosen, the panel and Update all cover the components whose `source` has an item (waiting, run or queue entry) in the chip's repos, plus components with no source and components whose source has no items on the page. A chip never hides a source it can't place. While the feed is lost the keys are disabled.
- **Why:** The design says the chip filters the deploy panel, but a component names a source and a chip names repos. Matching through the items the page already has needs no new field. Update all acting on rows the operator can't see would be a surprise, so it follows the same filter. A deploy of a build the page can't vouch for shouldn't go out on a stale feed.
- **Rejected:** A `repos` list on each component, which needs a contract change first, and showing every component under every chip.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** `console/design/screens/phase-2.md` section 2; `console/src/deploy-panel.ts` (`deployInScope`)
