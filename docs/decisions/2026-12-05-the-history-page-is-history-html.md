### 2026-12-05 The history page is `history.html`, with the route in its query

- **Decision:** The history page is its own file, `console/history.html`, built beside `index.html` and loading the same `app.js`. Its `#app` carries `data-page="history"`, which is how `app.ts` picks the page. The scope, repo and range are in the query (`?scope=<key>&repo=<repo>&days=30`), changed through the History API so Back works. A `repo` narrows the page to that repo until its chip is cleared. This replaces the first cut, a `#history` hash route.
- **Why:** Merging main brought the cockpit's History links, which go to `history.html?scope=&repo=` (see "The History link is a relative page with a query"). A hash route would have left those links on a 404. A second file needs a one-word change to the `cp` in the console's build script, so the PR is tier 2, not tier 1.
- **Rejected:** Keeping `#history` and rewriting the cockpit's links, which undoes a decision already merged. A router that reads both forms, which is two routes for one page.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #188, PR #192, `console/src/cockpit.ts` (`historyHref`), `.github/self-tier-map.yml` (`console/package.json` is tier 2)
