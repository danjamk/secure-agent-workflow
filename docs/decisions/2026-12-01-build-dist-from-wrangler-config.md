### 2026-12-01 Build dist/ from wrangler.jsonc, not deploy.sh

- **Decision:** `console/wrangler.jsonc` has `build.command` set to `pnpm build`, so `wrangler dev` and `wrangler deploy` build `dist/` first.
- **Why:** `assets.directory` is `./dist`, which is git-ignored, so a deploy from a fresh checkout (`console-deploy.yml`) or by hand would fail or ship an old `dist/`. The review asked for `pnpm build` in `console/deploy.sh`, but that file is tier 3 and a build agent can't change it. `wrangler.jsonc` is already in this PR, and the dry-run deploy from a tree with no `dist/` built it.
- **Rejected:** Editing `deploy.sh` or `console-deploy.yml` (tier 3, outside this agent's scope).
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Review of PR #149; `wrangler deploy --dry-run` with `dist/` removed
