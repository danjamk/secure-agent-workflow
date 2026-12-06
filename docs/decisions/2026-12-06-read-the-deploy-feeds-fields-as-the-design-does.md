### 2026-12-06 Read the deploy feed's fields as the design does

- **Decision:** For a `ready` row, `at` is when the build passed checks ("checks passed 12 min ago"). For a `deploying` row it is when the deploy started, and the row's elapsed time counts from it. `step` is one of the six names in the design (fetching, checks verified, installing, waiting for runs, restarting, healthy), matched without regard to case, with `_` read as a space; whatever follows the name (after `:`, `·` or in brackets) is shown under it. A step the console doesn't know is shown as it came. The POST's 202 body is not read. A `current` row keeps its "Deployed `<sha>` at `<time>`" note for 10 minutes after `at`, and the panel stays open that long. There is no Checks link on a failed row, because the feed names no URL for it.
- **Why:** `DeployComponent` (api.ts) has one `at` for every state and `step` as free text, and devbox#95's route isn't in this repo. These readings match the design's examples and fail soft: an unknown step still shows, and a row with no `at` just drops the time.
- **Rejected:** Adding fields to the contract from here: the plan says a change goes through a PR to the plan first.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** `console/src/api.ts` (`DeployComponent`); `console/design/components/DeployPanel.md`; `console/design/reference/phase-2-deploy.html`; devbox#95
