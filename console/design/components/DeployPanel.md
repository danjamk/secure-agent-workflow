# DeployPanel

Push-button deploys of the factory's own components: one row per component, a hold-to-deploy key per ready row, and live steps while deploying. Phase 2, from `factory.deploy` (devbox#95).

## Parts

- `oc-deploy` panel with an `oc-sect` header: `DEPLOYS`, a summary (`1 ready`), Hold to update all.
- `oc-deploy__table`: five columns (`__th` headers; `__td` cells; `__td--name`, `__td--end`). `oc-deploy__c-running` and `__c-ready` hide under 1100px, when `oc-deploy__sub` under the name takes their place.
- `oc-sha` (and `--dim` for a version not running), `oc-dstate--current|ready|deploying|rolledback|failed`.
- `oc-steps` with six `oc-step` (`--done`, `--now` with `--p` progress, `--bad`), spanning the row.
- `oc-deploy__note`: a full-width line for the deployer's note on an end state.
- `oc-hold`: a primary key with an `oc-hold__ring`.

## Rules

- Hold to deploy and Hold to update all use Stop's mechanics (1.5 s fill, release to cancel, Space or Enter held) but never Stop's colours.
- Update all deploys ready rows one at a time, in table order.
- Steps in order: fetching, checks verified, installing, waiting for runs, restarting, healthy. The current step names what it waits on.
- End states: deployed (row returns to `current` with a note) and rolled back (diamond, note with the reason). Both are also Recent cards.
- With every row current the panel is one line ("4 components current · Show"); it opens itself when a row needs attention.
- `deploy.available` false: no hold keys, and the header says how to deploy from the host.

The consumer provides the components and the hold handler.
