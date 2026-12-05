### 2026-12-05 The history page is a hash route in the same page

- **Decision:** The history page lives at `#history` in `index.html`, with the scope and range in the hash, not in a second HTML file such as `history.html`.
- **Why:** A new page file and the build step that copies it would change `console/package.json`, which is tier 2, and the issue is console-source work. A hash route keeps every URL relative to the page and needs no server rule, so it works at `/` and under a source's path.
- **Rejected:** A second HTML file, and a path such as `/history`, which the static host would need to know about.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #188, PR #192, `.github/self-tier-map.yml`
