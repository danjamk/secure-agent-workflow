### 2026-12-01 Build the console with tsc and cp

- **Decision:** `pnpm build` in `console/` runs `tsc -p tsconfig.build.json`, then copies `index.html`, the two stylesheets and `_headers` into `dist/`. `pnpm test` runs the build first, so the `dist/` test reads a fresh build.
- **Why:** The modules are plain ES modules with `.js` import specifiers, so no bundler is needed, and the issue forbids a new dependency (the lockfile is tier 3). Building inside `test` lets the test read `dist/` without Node types, which the test config doesn't have.
- **Rejected:** A bundler such as esbuild (a new dependency); a Node build script (needs Node types for the test project); a vitest global setup that runs the build (same).
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #147
