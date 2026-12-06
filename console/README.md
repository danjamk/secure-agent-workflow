# Console

The operator console (spec 0002): a Cloudflare Worker in the factory account, `saw-console`, on its own `workers.dev` hostname. Cloudflare Access protects the whole Worker. It will show what's waiting on the operator, what's running and spend, and let the operator stop a run. `design/` holds the approved design, and `docs/plans/console-phase-1.md` the build plan.

| Built | Not built yet |
| --- | --- |
| The Worker, `/health`, `/api/*` forwarded to the orchestrator, a placeholder page, the deploy (#105) | The Phase 1 screens (the console wave in the plan). The static build a local host serves is under [Static builds for local hosts](#static-builds-for-local-hosts) |

Today the console's one use is reading a run's log at `/api/runs/<run>/log`. Each run's status comment links to it.

## How it works

ADR-010 has the reasons, revised for a factory account with no custom domain.

- **Access covers the whole Worker,** including `/health`. Nothing on the console's hostname answers without the operator signing in.
- **`/api/*` goes to the orchestrator** over the `ORCHESTRATOR` service binding. The console forwards the request as the browser sent it, with Access's `Cf-Access-Jwt-Assertion` header, and drops cookies. If the header is missing, it copies the same token from Access's `CF_Authorization` cookie into it.
- **The console has no authority.** The orchestrator verifies the token itself on every `/api/*` request: the signature, the application, expiry, and the operator's email (`orchestrator/README.md`, Operator routes). A bug in console code can forward a request, but it can't make one the operator didn't.
- **Everything else is static files** from `dist/`, served without running the Worker, under the Content-Security-Policy in `_headers` (kept in `public/`). `pnpm build` writes `dist/`: the client modules compiled from `src/` (not `worker.ts`), `index.html`, the two stylesheets from `design/`, and `_headers`. Relative imports in `src/` carry a `.js` extension, because a browser can't resolve one without. `dist/` is git-ignored. `pnpm test` builds it first, and `wrangler dev` and `wrangler deploy` run `pnpm build` themselves (`build.command` in `wrangler.jsonc`), so a deploy never ships a missing or stale `dist/`. Running `vitest` on its own needs a `pnpm build` first.

## Setting it up

Do these in the factory account, once. Cloudflare has renamed some of these menus, so if a label differs, use whichever one your dashboard shows.

1. **Turn on Zero Trust.**
   - **Zero Trust** → choose a team name: lowercase letters, digits and hyphens. It becomes `<team>.cloudflareaccess.com`.
   - Choose the **Zero Trust Free plan**. It asks for payment details. Cloudflare's docs say you won't be charged.
   - The default sign-in method is your Cloudflare login. Optional: **Integrations** → **Identity providers** → **One-time PIN**.
2. **Deploy the console.** `console-deploy.yml` runs when a change to `console/` merges. You can also run it from the Actions tab.
3. **Protect it.**
   - **Workers & Pages** → `saw-console` → **Access** → **Protect this Worker behind Access** → **All traffic** → policy **Cloudflare account** → **Apply Access**.
   - **Cloudflare account members** is enough while you're the factory account's only member. The orchestrator also requires your email (`OPERATOR_EMAIL`) on every `/api` request, so a member who isn't you could open the placeholder page and nothing else. Before adding anyone to the account, tighten the policy to your email in **Zero Trust** → **Access** → **Applications**.
   - The Access tab also shows the **AUD tag**, and the **JWKS** URL, whose host is `<team>.cloudflareaccess.com`.
4. **Give the orchestrator its settings.** Put these in `.env.local`, then store each one with `broker.sh set-factory`:

   | `.env.local` | Broker setting | Where to find it |
   | --- | --- | --- |
   | `ACCESS_TEAM` | `access-team` | Zero Trust → Settings |
   | `ACCESS_AUD` | `access-aud` | The application → Edit → Additional settings → Application Audience (AUD) Tag |
   | `OPERATOR_EMAIL` | `operator-email` | The email Access signs you in with |
   | `CONSOLE_URL` | `console-url` | The console's `workers.dev` URL, `https://` included, no trailing slash |

   ```bash
   AWS_PROFILE=saw bash deploy/broker/aws/broker.sh set-factory <owner>/<repo> access-team
   ```

   Then run `orchestrator-deploy` from the Actions tab. Its rollout takes several minutes: the orchestrator runs containers, and Cloudflare moves traffic to a new version gradually. All four settings are optional in the deploy, so the orchestrator deploys without them. Until they're set, it refuses every `/api` request and posts no log link.
5. **Check it.**
   - Open `<console URL>/api/runs/<run>/log` for a recent run. You should see its log after signing in.
   - A browser that isn't signed in should get Access's sign-in page.
   - The orchestrator's own URL should return 403 for the same path.

**Log links and public repos.** On a private repo, a run's status comment and PR link the log in full. On a public repo they give only the path, because the console's hostname would also give away the orchestrator's, and neither goes into public comments.

## Live results

2026-11-09, build `0.1.20+2dc5a5b`, with Access set up as above on the Zero Trust Free plan.

| Check | Result |
| --- | --- |
| Signed in, a run's log through the console | The log from the #10 test on agent-testbed #53, as plain text, with the 4 removed tokens shown as `[removed]`. So Access's token reached the orchestrator through the binding, and passed its checks |
| Signed out, the console's log URL and `/health` | 302 to Access's sign-in page |
| The orchestrator's own URL, the same log path | 403 |
| The orchestrator's `/webhook`, unsigned | 401, from its own signature check |
| First deploy with the settings | `access-team` was skipped as optional, because it hadn't been stored. The new version took about 7 minutes to get traffic, so the 30-second `/health` check failed a deploy that worked. The check now waits up to 15 minutes |

Not yet checked: whether the token arrives as the header or only as the cookie. Either way works. And the log itself is the agent's raw event stream, one JSON object per line, which is complete but hard to read. #108 adds a readable view.

## Stop

Stop is the console's only action (ADR-010), and it appears only when `api/factory` says `stopAvailable` is true, so a snapshot feed shows none. The operator holds it for 1.5 seconds, by pointer or by holding Space or Enter. Releasing early, leaving the button or hiding the page sends nothing. A completed hold sends one `POST api/runs/<repo>/<issue>/stop` with `Content-Type: application/json` and the body `{}`, then reads `api/runs` every 2 seconds, showing each stop step, until the run reads stopped, with who stopped it and when. A failed request shows its error and leaves the run running. While the feed is lost Stop still sends, and says it confirms when the feed returns. Each state is announced through an `aria-live` region. The code is `src/stop.ts`; `test/stop.test.ts` has the cases.


## Pause and Resume

Pause and Resume are queue actions per source (ADR-013): nothing new starts, or starting resumes, and running work is untouched. They appear only where `api/factory` says `controls.pause` or `controls.resume` is true, so a feed without the routes shows neither. They are Stop's hold: 1.5 seconds, by pointer or Space or Enter, and releasing early, leaving the button or hiding the page sends nothing. A completed hold sends one `POST api/pause` or `api/resume` with `{ source, reason }` (the source is left out when the feed names none), then reads `api/factory` every 2 seconds, showing "Pausing…" or "Resuming…", until that source's `pause` changes, and then "paused by @who" or "resumed". A rejected request shows its error and changes nothing. Resume shows the current pause (reason, who, since when) above the hold, is offered only for the operator's own pause, and waits while that source's feed is stale. The code is `src/controls.ts`; `test/controls.test.ts` has the cases.

## Deploy panel

The panel below the card stacks draws `factory.deploy` (devbox#95): one row per component with its running and ready versions (short SHAs, and how long ago the ready build passed checks) and its state. A feed without `deploy` has no panel, and `deploy.available` false leaves versions and states with no keys and the line "deploy from the host: dx deploy". With every row current the panel is one line ("4 components current · Show"); it opens itself when a row is ready, deploying, rolled back or failed, or deployed within the last 10 minutes. It has the id `deploy`, which a DEPLOY card's reference links to.

Each ready row has a Hold to deploy key, and the header has Hold to update all. They are Stop's hold: 1.5 seconds, by pointer or Space or Enter, and releasing early, leaving the key, hiding the page or a lost feed sends nothing. A completed hold sends one `POST api/deploy` with `{ component }`, then reads `api/factory` every 2 seconds while anything deploys. The row shows the deployer's `step` among the six (fetching, checks verified, installing, waiting for runs, restarting, healthy) until its state settles, then "Deployed `<sha>`" or "Rolled back to `<sha>`" with the deployer's note. Update all asks for the ready rows one at a time, in table order, and stops at a rollback, a failure or a rejected request. A rejected request shows its error and changes nothing. The code is `src/deploy.ts` (the hold and the requests) and `src/deploy-panel.ts` (the markup); `test/deploy.test.ts` has the cases.

Refresh and Check now are plain clicks, not holds, because they change nothing but timing. Refresh, in the header, reloads the three feeds now, restarts the 15 second timer and is disabled while a refresh is in flight. Check now appears on a source panel only where that source's `controls.check` is true (optional in `api/factory`, false when absent). One click sends one `POST api/check` with `{ source }` (`{}` when the feed names none), shows "Checking…" and reads `api/factory` every 2 seconds until that source's `generatedAt` changes, for 30 seconds at most. A rejected request shows its error and changes nothing. The code is `src/check.ts`; `test/check.test.ts` has the cases.

## The cockpit band

Under the header the page shows the scope chips and the cockpit band (plan `docs/plans/console-phase-2.md`, C-2; the design is `console/design/screens/phase-2.md`). The code is `src/cockpit.ts`; `test/cockpit.test.ts` has the cases.

- **Scope chips:** All first, then `factory.projects` in feed order, else one per repo; none when the feed has one repo. Each chip shows its waiting count. The chosen chip is kept per device (`oc.scope` in local storage), a key the feed no longer has reads as All, and it filters the band and the Waiting, Now, Next and Runs lists. Spend, slots, pause and the source panels stay the factory's.
- **Work:** three counts (waiting on me, running, queued), one stacked bar, and a thin bar per repo on one scale. A repo's row is a link to `history.html?scope=<chip>&repo=<repo>`, relative to the page; it opens the history page below.
- **Spend:** the compact dial for today's spend, the near-limit band, the limit and the forecast at midnight, with a bullet-bar strip under 700px.
- **Last 24 hours:** from `factory.last24h`, with the "History and trends" link. A feed without it has no panel, and the dial takes its column.
- **Header:** Refresh, then Check now. Check now sends one `POST api/check` for each source in the chosen scope that has `controls.check` true: every such source under All, and under a project the ones that hold its repos' items. It is hidden when no source qualifies.

On a combined feed each entry in `factory.sources` gets a panel with its own spend, slots, pause and feed-lost state. A stale source is struck through alone, and figures across sources name the source they leave out. Runs and waiting items name their source. A single-source feed with controls gets one small "Queue" panel.

## History

History is its own page, `history.html`, next to `index.html` and built from the same `app.js` (its `#app` carries `data-page="history"`), so its URLs stay relative to the page. The header's History link and the cockpit's links open it. The scope, a repo within it and the range are in the query (`history.html?scope=<key>&repo=<repo>&days=30`), so a reload or a shared link lands on the same view; a `repo` narrows the page to that repo until its chip is cleared. It reads `GET api/history?days=<n>` (never fewer than 14, since each tile's shape is the last 14 days) and the cockpit's three routes, for the same scope chips. A feed that answers 404 keeps no history, and the page says so.

Six tiles, over 7, 30 or 90 days: merged per day, runs per day (bars), start to merge, waiting on the operator, first-pass merges and spend per merge. The history row's Phase 2 fields are all optional: `repo` (so a chip can filter), `firstPassMerged`, `startToMergeMedianSec`, `waitMedianSec` and `waitTotalSec`. A tile whose field the feed doesn't send says "Not available yet". A feed whose rows have no `repo` can't be scoped, and the page says so. The code is `src/history-model.ts` (pure) and `src/history.ts`; `test/history.test.ts` has the cases.

## Static builds for local hosts

A local host, such as klondike, serves the console as static files next to its snapshot feed (ADR-012). It never builds the console itself: that would run package installs as an admin on a machine where agents run.

- On every merge that changes `console/`, `console-deploy.yml`'s `publish-static` job packs `console/public` as `console-static-<version>-<sha>.tar.gz`, with a `.sha256` beside it, and attaches both to the long-lived prerelease `console-builds`. Older builds stay, so a pinned build keeps working.
- A host pins one build by file name and SHA-256. It downloads both, runs `sha256sum -c`, and unpacks the tarball where its server serves static files (on klondike, the aggregator's `www`, devbox ADR-013).
- What it serves: the same frontend as the Worker, reading the host's snapshot feed under the same `/api/*` paths (ADR-012).

## Contracts with other components

| Component | What the console expects |
| --- | --- |
| `orchestrator/` | The `/api/*` routes, reached through the `ORCHESTRATOR` service binding, which check the Access token themselves. Today that's the log route. The Phase 1 screens add the waiting, runs, factory and stop routes (spec 0002). The console never talks to a sandbox |
| GitHub | Read-only, through the orchestrator: blocked issues and their handoff notes, PRs waiting on approval, check runs. Every action other than Stop is a link out to GitHub |
| Cloudflare Access | Protects the whole Worker, and signs the token the orchestrator checks. The console shows the identity and forwards the token |

The console holds no credential, and nothing the orchestrator doesn't already hold (spec 0001).

## Other options for a fork

| Option | Trade-off |
| --- | --- |
| No console: GitHub notifications and the Slack digest only | Nothing to build or host, but no one place shows spend or what's running |
| A GitHub Projects board fed by labels | Familiar and free, but no live run state, cost or Stop |
| A custom domain, with a Workers route sending `/api/*` to the orchestrator | ADR-010's first topology. No service binding, but a domain to buy and manage |
