### 2026-12-06 Stamp every module import with the build version

- **Decision:** The build rewrites every relative import in `dist/*.js`, and `app.js` in both pages, to carry `?v=<version>-<shortsha>` (`console/stamp.mjs`), not only the imports in `app.js`. `boot.js` is unstamped, and the startup guard stops watching once the first render completes, so later errors never replace the page.
- **Why:** A mixed cache can come from any module importing another, not just `app.js`. The page must load `boot.js` by a stable name so it always runs.
- **Rejected:** Editing the TypeScript sources to hard-code imports with a version: the sources would then need a generated value checked in.
- **Decided by:** Claude, the build agent for #202
- **Approved by:** None
- **Evidence:** #202; `console/test/dist.test.ts`, `console/test/boot.test.ts`
