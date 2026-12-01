### 2026-12-01 No build.command in wrangler.jsonc

- **Decision:** `console/wrangler.jsonc` has no `build.command`. `dist/` is built by `pnpm build` in `deploy.sh` and the `publish-static` job, which the operator's #148 added. The placeholder `console/public/index.html` is deleted, since `dist/index.html` comes from `console/index.html` and `publish-static` no longer packs `public/`.
- **Why:** Review of PR #149 found that `build.command` made `wrangler deploy` run the `build` script from `console/package.json` with the factory deploy token exported. `package.json` and `wrangler.*` are tier 2, so a bot could change that script and have it run with the token, while `deploy.sh` is tier 3 because of that token. An earlier commit on this branch put the command there to get around `deploy.sh` being tier 3, which defeats the control.
- **Rejected:** Keeping `build.command`; editing `deploy.sh` or `console-deploy.yml` from this PR (tier 3, and #148 already did it).
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Review of PR #149; #148
