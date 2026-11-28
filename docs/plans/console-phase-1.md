# Plan: Operator console, Phase 1

Status: Draft · Date: 2026-11-06 · Revised: 2026-11-24 (two feeds and the MCP server, ADR-012), 2026-11-25 (pause, resume and combined feeds, ADR-013) · Spec: [0002](../specs/0002-operator-console.md) (Phasing, Stop) · ADRs: [010](../adr/ADR-010-console-stop-route.md), [012](../adr/ADR-012-console-feeds.md), [013](../adr/ADR-013-console-pause-resume.md) · Epic: #35

## Summary

Phase 1 of the operator console: one read-only screen per device showing what's waiting on the operator, runs from the last 24 hours and spend today, plus Stop on running rows. It is six human-authored issues, which add the console's workspace, gate and deploy, the orchestrator routes it reads from, the MCP dependency and a published static build, and one wave of nine console issues that build against a fixed route contract. Since ADR-012 the same frontend also reads a snapshot feed: static files a local host's dispatcher writes, served over the operator's tailnet. The eighth issue is an MCP server that reads the same routes. Design: `console/design/`, screens in `console/design/screens/phase-1.md`.

**Sequencing.** Phase 1 is not a build order step. It follows step 1's orchestrator work (#9 to #13, workflow-loop W1-4) and nothing waits on it.

- **The wave can start before #13 and W1-4.** Every console issue builds and tests against fixtures of the route contract below. It needs only H-1 and operator tasks 1 and 2. It does need a working build agent, so #9 first. Until #13 lands there's no queue or "blocked by" gating, so dispatch one issue at a time.
- **Earliest real data:** Waiting on you, once #9 and H-2 merge. Runs and Spend today, once #13 and W1-4 merge (W1-4 waits on #10 and workflow-loop W1-3), and then H-3. Stop, once #11 and H-4 merge.
- **Phase 1 is done** no earlier than the end of build order step 1.

| Wave | Goal | Issues | Tier 2 or 3 PRs | Runs | Recommended cap | Profiles |
| --- | --- | --- | --- | --- | --- | --- |
| Before the wave | Workspace, gate, deploy, orchestrator routes, MCP dependency and static build (human-authored) | 6 | 6 tier 3, authored by the operator | Not dispatched | — | — |
| 1 | Phase 1 console, MCP server, pause and resume | 9 | 0 with operator task 1; 9 without it | One at a time | 1 | 3 standard-medium, 6 standard-high |

## Human-authored issues

These change tier 3 paths in this repo: `orchestrator/**`, `.github/**`, the root `package.json`, `pnpm-lock.yaml`, `pnpm-workspace.yaml` and `Makefile`. No agent may author them, so they are issues for the operator, like #9 to #13.

They are sub-issues of #35 with **no milestone**. `/dispatch` labels every open issue in the milestone it's given, and `wave-planning.md` keeps tier 3 out of waves, so the wave milestone holds only agent issues. The wave's issues link to these as "blocked by" where the dependency is real.

They have no `run:*` label, since no agent runs them. Otherwise they follow the issue template.

### H-1: Add the console to the workspace, the gate and the factory deploy

> Revised 2026-11-06: this is #105, on `workers.dev` behind Worker-level Access with a service binding to the orchestrator, since the factory account has no custom domain (ADR-010, revised).

- **Area:** `area:console`
- **Expected tier:** 3, because it changes `pnpm-workspace.yaml`, `pnpm-lock.yaml`, `Makefile` and `.github/workflows/`
- **Author:** the operator
- **Data change:** none
- **Blocked by:** nothing

**Background.** Console issues can't add dependencies: the lockfile is tier 3 here. So this issue installs everything the wave needs, wires `make check` into the gate, and deploys the console like the orchestrator. The console is static assets plus a Worker that serves only `/health` (ADR-010, Topology).

**Tasks**

- [ ] `console/package.json` with dev dependencies only: `typescript`, `vitest`, `happy-dom`, `wrangler`, `@cloudflare/workers-types`, at the orchestrator's versions where shared. Scripts: `typecheck`, `test`, `build` (`tsc` to `console/dist`, then copy `index.html` and `design/*.css` into it), `check`.
- [ ] `console/tsconfig.json`, and `console/Makefile` with `check` matching `orchestrator/Makefile`.
- [ ] Add `console` to `pnpm-workspace.yaml`, update the root lockfile, and add `$(MAKE) -C console check` to the root `Makefile`.
- [ ] `console/wrangler.jsonc`: factory account, the console's hostname, static assets from `dist`, `run_worker_first` for `/health`, a `VERSION` variable. Stub `console/src/worker.ts` returning 404, so the build passes.
- [ ] `console/public/_headers` with `Content-Security-Policy: default-src 'self'; script-src 'self'; connect-src 'self'; style-src 'self'; frame-ancestors 'none'`.
- [ ] `.github/workflows/console-deploy.yml`: deploy on merge to `main` when `console/**` changes, through the `factory` environment, as `orchestrator-deploy.yml` does.

**Acceptance**

```bash
make check
```

- The deploy workflow's run on merge deploys the console, and its hostname answers only through Cloudflare Access.

**References:** ADR-010, `orchestrator/Makefile`, `.github/workflows/orchestrator-deploy.yml`, `.github/self-tier-map.yml`

### H-2: Verify the Access identity in the orchestrator and serve the waiting route

> Revised 2026-11-06: the Access verifier was built in #101, with the log route. This issue keeps the waiting route. There's no Workers route: the console forwards `/api/*` over its binding (#105).

- **Area:** `area:orchestrator`
- **Expected tier:** 3, because it changes `orchestrator/**`
- **Author:** the operator
- **Data change:** none
- **Blocked by:** nothing. Real data needs #9, so agent PRs exist

**Background.** ADR-010 has the orchestrator verify the Cloudflare Access JWT on every `/api/*` request, so `/api/*` on its own hostname, which Access doesn't cover, gets 403. The waiting route reads GitHub with installation tokens the orchestrator already mints, so the console holds nothing.

**Tasks**

- [ ] An Access verifier per ADR-010: signature against the team's published keys (cached), `aud`, expiry, `email` equal to `OPERATOR_EMAIL`. New variables `ACCESS_TEAM`, `ACCESS_AUD`, `OPERATOR_EMAIL`. Fail closed.
- [ ] A Workers route sending `/api/*` on the console's hostname to the orchestrator. The webhook path stays outside Access.
- [ ] `GET /api/waiting` per the contract below: blocked issues with the **Question** line of the latest handoff note, open agent PRs waiting on the owner's approval with their tier line, and agent PRs with a failed check. Across `ALLOWED_REPOS`, cached for 10 seconds.
- [ ] Every response carries `generatedAt` and `operator`.
- [ ] Tests: a missing, badly signed, wrong-audience and expired JWT, another email, and the owner's; each waiting kind from fixture GitHub responses; the webhook path unaffected.

**Acceptance**

```bash
make -C orchestrator check
```

- On the deployed console's hostname, `GET /api/waiting` returns the owner's items; on the orchestrator's own hostname it returns 403.

**References:** ADR-010, spec 0002 (Phase 1), `console/design/screens/phase-1.md` (Data each section needs), `orchestrator/README.md`

### H-3: Serve the runs and factory routes

- **Area:** `area:orchestrator`
- **Expected tier:** 3, because it changes `orchestrator/**`
- **Author:** the operator
- **Data change:** none, it reads existing records
- **Blocked by:** H-2, #13, workflow-loop W1-4

**Background.** Runs and Spend today read the run records (W1-4) and the coordinator (#13, ADR-005). Some fields need data those issues don't record yet (Gaps, below). Return them as `null` until they do; the console shows a dash.

**Tasks**

- [ ] `GET /api/runs?since=<time>` per the contract: runs started or ended since then, newest first, across `ALLOWED_REPOS`, at most 24 hours back.
- [ ] `GET /api/factory` per the contract: spend for the current UTC day, limit, paused, reset time, hourly spend series, slots, queue counts, active milestones, merged today.
- [ ] Tests for a running, escalated, stopped and failed run, a paused queue, and a day with no runs.

**Acceptance**

```bash
make -C orchestrator check
```

- With one live run on the testbed, `GET /api/runs` on the console's hostname lists it as `running` with its profile and model.

**References:** spec 0002 (Phase 1), ADR-005 (daily spend), ADR-008 (run profiles), workflow-loop plan W1-4

### H-4: Add the stop route

- **Area:** `area:orchestrator`
- **Expected tier:** 3, because it changes `orchestrator/**`
- **Author:** the operator
- **Data change:** `expand`, two-way: stop steps with times on the run's state
- **Blocked by:** H-2, #11

**Background.** ADR-010: `POST /api/runs/<repo>/<issue>/stop` runs #11's stop for the Access-verified operator, then labels and comments in GitHub with the App's token. It must work when GitHub reads fail, because Stop survives a lost feed (spec 0002, hard constraint 7).

**Tasks**

- [ ] The route, with ADR-010's checks in order: JWT and email, `Content-Type: application/json`, `Origin` equal to the console's hostname, repo in `ALLOWED_REPOS`, a live run.
- [ ] Run #11's stop, then add `agent:stop` and comment on the PR: "Stopped by `<APPROVER_LOGIN>` from the operator console."
- [ ] Record the stop steps with times (`requested`, `token_revoked`, `sandbox_torn_down`), `stoppedBy` and `stoppedAt`, and return them in `/api/runs`.
- [ ] Return 202 with the run's state; a second stop on the same run returns 202 and changes nothing.
- [ ] Tests under `test:security`: each failed check changes nothing; the owner's stop ends network access for the run; a stop while GitHub reads fail still stops the run.

**Acceptance**

```bash
make -C orchestrator check
```

- A stop from the deployed console ends a testbed run, and the PR shows the label and the comment.

**References:** ADR-010, #11, spec 0002 (Stop)

### H-5: Add the MCP SDK to the console workspace

- **Area:** `area:console`
- **Expected tier:** 3, because it changes `pnpm-lock.yaml`
- **Author:** the operator
- **Data change:** none
- **Blocked by:** H-1

**Background.** ADR-012: `console/mcp/` is a stdio MCP server built from the console's typed client. Wave issues can't add dependencies, so this installs the one W1-8 needs and gives it a build target.

**Tasks**

- [ ] Add `@modelcontextprotocol/sdk` to `console/package.json` as a dependency, pinned exactly, and update the root lockfile.
- [ ] A `build:mcp` script that compiles `console/mcp/` to `console/dist-mcp/mcp.js`, runnable with `node`. Add `dist-mcp` to `.gitignore`.
- [ ] Stub `console/mcp/index.ts` that starts a server with no tools, so the build passes.

**Acceptance**

```bash
make -C console check && pnpm -C console build:mcp
```

**References:** ADR-012

### H-6: Publish the console's static build for local hosts

- **Area:** `area:console`
- **Expected tier:** 3, because it changes `.github/workflows/`
- **Author:** the operator
- **Data change:** none
- **Blocked by:** H-1

**Background.** ADR-012: a local host serves the console as static files next to its snapshot feed, installed at a pinned version and checked against its SHA-256. The host can't build it: that would run package installs as an admin on a machine where agents run.

**Tasks**

- [ ] In `console-deploy.yml`, after the deploy, pack the static output (no Worker) as `console-static-<version>.tar.gz` and its `.sha256`, and attach both to one long-lived prerelease, `console-builds`. Older assets stay, so a pinned version keeps working.
- [ ] `console/README.md`: how a local host installs a build and what it serves (ADR-012, snapshot feed).

**Acceptance**

- After a console merge, the prerelease has the new tarball, and `sha256sum -c` passes on a download.

**References:** ADR-012. Open: this repo has no tags in build mode. `console-builds` would be its one tag; the alternative, Actions artifacts, expire after 90 days.

## Route contract

H-2 to H-4 serve this, and the wave builds against it. All times are ISO 8601 UTC, money is USD as a number, and a field the orchestrator can't fill yet is `null`. A change goes through a PR to this plan first.

Two feeds serve the read routes (ADR-012): the orchestrator, and a snapshot feed of static files on a local host. Both fill every field. On the snapshot feed, `operator` is the configured operator, `/api/runs` ignores `since` and returns the last 24 hours, and the stop route doesn't exist.

ADR-013 adds pause and resume per source and combined feeds that show several sources. A single-source feed sets `source` and `host` to its own names, or `null` on a single orchestrator feed, and `factory.sources` to `null`. A combined feed tags every waiting item and run row with `source` and fills `factory.sources`; it never sums limits or slots across sources.

```ts
type Operator = { email: string; login: string };
// Added by ADR-013, on every response: which source and host it describes.
type Origin = { source: string | null; host: string | null };

// GET /api/waiting
type Waiting = Origin & {
  generatedAt: string; operator: Operator;
  items: Array<{
    source?: string;              // combined feed only (ADR-013)
    kind: "blocked" | "approval" | "failed";
    repo: string; since: string;
    issue: { number: number; title: string; url: string; area: string | null };
    question: string | null;      // blocked: the handoff note's Question line, as plain text
    replyUrl: string | null;      // blocked: the handoff note comment
    pr: { number: number; title: string; url: string; tierLine: string | null;
          tierFiles: string[]; checksPassed: number; checksTotal: number } | null;
    failedCheck: { name: string; url: string } | null;   // failed
    profile: string | null; runs: number | null; costUsd: number | null;  // failed
  }>;
};

// GET /api/runs?since=<time>
type Runs = Origin & {
  generatedAt: string; operator: Operator;
  runs: Array<{
    source?: string;              // combined feed only (ADR-013)
    id: string; repo: string;
    issue: { number: number; title: string; url: string; area: string | null;
             milestone: string | null; expectedTier: 1 | 2 | 3 | null;
             holdsLock: boolean | null; blocks: number[] };
    state: "queued" | "waiting" | "running" | "blocked" | "in review" | "merged" | "failed" | "stopped";
    startedAt: string; endedAt: string | null;
    profile: string; model: string; escalated: boolean;
    costUsd: number | null; budgetUsedPct: number | null;
    prUrl: string | null; logUrl: string | null;
    stoppedBy: string | null; stoppedAt: string | null;
    stopSteps: Array<{ step: "requested" | "token_revoked" | "sandbox_torn_down"; at: string }>;
  }>;
};

// GET /api/factory
type Factory = Origin & {
  generatedAt: string; operator: Operator;
  spend: { todayUsd: number; limitUsd: number; paused: boolean; resetsAt: string;
           hourly: Array<{ hour: string; usd: number }> | null };
  slots: { used: number; cap: number };
  queued: number; queuedBehindSpend: number;
  milestones: Array<{ repo: string; title: string }>;
  mergedToday: number;
  // Added by ADR-012. Why nothing new starts, or null while dispatching.
  pause: { reason: "spend" | "operator" | "usage_limit"; since: string;
           until: string | null;      // null: until someone resumes it
           note: string | null;            // operator: the reason they gave
           by: string | null } | null;     // operator: who paused (ADR-013)
  // Each issue waiting to start, with every reason (spec 0002, Waiting reasons).
  queue: Array<{ repo: string; issue: { number: number; title: string; url: string };
                 reasons: Array<{ kind: "blocker" | "area_lock" | "slot" | "spend" | "paused" | "other";
                                  detail: string }> }>;   // e.g. "#43 not merged"
  stopAvailable: boolean;             // false on the snapshot feed
  // Added by ADR-013. Whether api/pause and api/resume exist on this feed.
  controls: { pause: boolean; resume: boolean };
  // Combined feed only, else null: one summary per source, never summed.
  sources: Array<{ source: string; host: string | null; generatedAt: string;
                   stale: boolean;      // generatedAt more than 3 minutes old
                   pause: Factory["pause"];
                   spend: { todayUsd: number; limitUsd: number; paused: boolean; resetsAt: string };
                   slots: { used: number; cap: number }; queued: number;
                   controls: { pause: boolean; resume: boolean } }> | null;
};

// POST /api/runs/<repo>/<issue>/stop, body {}, Content-Type: application/json
// 202 { runId: string; state: "stopping" | "stopped" }

// GET /api/history?days=<1-366>&source=<name> (ADR-013). Optional: only feeds that keep
// history serve it; others return 404. Aggregates of the history records (#123), one row
// per source per day, newest first. day is the host's local date. Interrupted runs
// (endedBy dispatcher_stop or found_dead) count in runs and costUsd, not in failed.
type History = {
  source: string | null; generatedAt: string; days: number;
  rows: Array<{ source: string; day: string;      // YYYY-MM-DD
                runs: number; costUsd: number; interrupted: number; failed: number;
                merged: number; costPerMergedUsd: number | null }>;
  note?: string;                      // e.g. "no history logs yet"
};

// POST /api/pause and /api/resume (ADR-013), only when factory.controls says so.
// Body { source?: string; reason: string }, Content-Type: application/json.
// source is required on a combined feed and ignored on a single-source feed.
// 202 { requestId: string; state: "pausing" | "resuming" }; repeating one in effect is 202, no change.
```

## History records

The route contract is the live view: the current state and the last 24 hours, rewritten each pass. History is a log of what happened, which nothing rewrites. Every runtime records the same three kinds of record, so the console, `/api/history` and any audit read one format whichever runtime they look at. These definitions are the copy this repo's code reads of claude-shared's run-record standard. A change starts in the standard, then comes here in the same form.

**Where the records go.** A local host's dispatcher appends them to one file per source per local day, next to its snapshot feed (ADR-012). The orchestrator keeps the same records in its own store, and exports them when the console needs them. `/api/history` (Route contract) serves aggregates of them.

```ts
// Written once, when a run ends: the Runs row as it stood then, plus these fields.
type RunRecord = Runs["runs"][number] & {
  schema: "run-record/1";
  source: string;                 // which runtime instance wrote it: the dispatcher's workspace, or the orchestrator's name
  host: string;                   // the machine it ran on
  attempt: number;                // 1 for the first run of this issue, then 2, 3, ...
  endedBy: "agent" | "timeout" | "budget" | "dispatcher_stop" | "found_dead";
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number } | null;
  durationS: number;              // endedAt minus startedAt, in seconds
  budgetUsd: number | null;       // the run's budget cap
  blockedReason: string | null;   // set when the run ended blocked: the handoff note's question
};

// When a PR's fate is seen. It comes later than the run that opened it, so it's its own
// record. Readers join outcomes to runs on repo and pr.
type PrOutcome = {
  schema: "pr-outcome/1";
  source: string; repo: string;
  pr: number; issue: number | null;
  outcome: "merged" | "sent_back" | "needs_operator" | "closed";
  at: string;
  by: string;                     // "dispatcher", the reviewing session, or the operator's login
};

// When a pause or resume (ADR-013) is applied or rejected.
type Control = {
  schema: "control/1";
  source: string; id: string;     // id is the request's
  action: "pause" | "resume";
  by: string; reason: string;     // who asked, and why
  requestedAt: string; appliedAt: string;
  result: string;                 // "applied", or "rejected: <why>"
};
```

Rules:

- **One JSON object per line, append only.** Every line carries `schema`. A writer appends whole lines, one write each, and a reader skips a partial last line. Records are kept indefinitely; at a few kilobytes a day there's no rotation, to be revisited at 100 MB.
- **Unknown is `null`, never `0`.** A run with no cost figure is unknown, not free.
- **Times are ISO 8601 UTC, and money is USD as a number,** as in the route contract.
- **No secrets, prompts, file contents or company data in a record.** Issue titles and URLs are fine.
- **Interrupted runs aren't failures.** A run with `endedBy` `dispatcher_stop` or `found_dead` stays out of failure rates. Its cost still counts.
- **Versions.** Adding a field keeps the version. Renaming or removing one, or changing what it means, bumps it, as in `run-record/2`. Readers accept every version they know.

The measures the console computes from them, the same way the ceremonies do:

| Measure | Formula |
| --- | --- |
| Failure rate | Run records with `state` `failed` and `endedBy` `agent`, divided by runs, leaving out interrupted runs |
| Hold rate | PR outcomes that are `sent_back`, divided by all PR outcomes |
| Merged without the operator | `merged` outcomes whose `by` isn't an operator login, divided by all `merged` outcomes |
| Cost per merged PR | The sum of `costUsd` over runs whose PR merged, divided by merged PRs |
| Spend | The sum of `costUsd` in the window, over all runs |

Time from an issue being ready to its merge needs the ready time, which no record carries yet, so it's left out until one does.

## Wave 1: Phase 1 console

Milestone: `Wave 1: Console phase 1`

**Operator tasks before dispatch:**

1. **Make console code tier 1** in `.github/self-tier-map.yml` (tier 3). Recommended: tier 1 `console/src/**`, `console/test/**`, `console/index.html`; tier 2 `console/package.json`, `console/tsconfig.json`, `console/wrangler.*`, `console/public/**`. Today every console path is unmatched, so tier 2, and the wave would be nine approvals against a guideline of three. The console holds no credential and no authority (ADR-010), so its UI code is low risk.
2. **Create the Cloudflare Access application** for the console's hostname in the factory account, allowing only the operator's email. Set `ACCESS_TEAM`, `ACCESS_AUD` and `OPERATOR_EMAIL` on the orchestrator.
3. Merge H-1 before dispatching W1-1.

**Runs:** one at a time, because all nine are `area:console`. Recommended cap: 1.

**Done when:** behind Access, the deployed console shows the three Phase 1 sections from live data on desktop and at 390px, and holding Stop on a testbed run ends it, with the orchestrator's comment on the PR. With only the wave merged, the same screens render from fixtures in tests, including the snapshot-feed fixture with Stop hidden, and the MCP server answers `why_idle` from a fixture.

**Data changes:** none. The console stores nothing; the Dial or Runway choice is kept in the browser's local storage.

**Depends on, outside this plan:** H-1 to H-4; #9, #10, #11, #13 and workflow-loop W1-4 through them.

**Rules for every issue in this wave** (repeated in each issue's Background):

- Change only `console/`. Never edit `console/design/`. If the design lacks something, block and ask; design changes go through Claude Design.
- Add no dependency. The lockfile is tier 3 here; H-1 installed what the wave needs. If you need another, block and ask.
- Keep the frontend feed-agnostic (ADR-012): URLs relative to the page (`api/waiting`, not `/api/waiting`), nothing that depends on Cloudflare.
- Never put approve or merge in the console. Approve, reply and every other action except Stop are links out to GitHub.

### W1-1: Serve the console shell and a typed data client

- **Area:** `area:console`
- **Expected tier:** 1, because it changes `console/src/**`, `console/test/**` and `console/index.html` (2 without operator task 1)
- **Run profile:** `standard-medium`, because it's a small Worker and a typed client in an existing pattern
- **Data change:** none
- **Blocked by:** H-1

**Background.** The console is static assets plus a Worker that serves `/health` (ADR-010). The page calls the orchestrator's routes same-origin; the console holds no credential. The fixtures written here are what every later issue tests against, so they follow spec 0002's example data exactly. Wave rules above apply.

**Tasks**

- [ ] `src/worker.ts`: `GET /health` returns `<version>+<shortsha>` from `VERSION`; anything else 404.
- [ ] `index.html` loading `tokens.css`, `components.css` and `app.js`, with an empty root element.
- [ ] `src/api.ts`: types and fetch functions for the three read routes and the stop route, exactly as in the plan's route contract. A malformed response throws a typed error; it never returns partial data. Parse the body as JSON whatever the `Content-Type` says: the snapshot feed is served as `text/plain` (ADR-012). Validate the shape, not the header.
- [ ] Every request and asset URL is relative to the page: `api/waiting`, `api/runs/<repo>/<issue>/stop`, `app.js`, `tokens.css`. Never a leading `/`. The same build then works at `/` and under a source's path such as `/<source>/` (ADR-012). A test fails on any `fetch`, `src` or `href` starting with `/`.
- [ ] Fixtures in `test/fixtures/` for: working, healthy, paused for spend, paused by the operator (snapshot feed: `stopAvailable: false`, `pause.reason: "operator"` with a note, a queue with reasons), stopping, stopped. Working is spec 0002's example data: waiting #48 blocked, #47 approval, #46 failed; seven runs (#40 and #41 merged, #42 and #50 running with #50 escalated, #46 failed, #47 in review, #48 blocked); $41.20 of $75 at 14:20 UTC, $6.40 in the 13:00 UTC hour; slots 2 of 3.
- [ ] Tests: `/health`, each fixture parses, and a response missing a required field throws.

**Acceptance**

```bash
make -C console check
```

- `GET /health` on the deployed console returns the build id.

**References:** ADR-010, this plan's route contract, spec 0002 (Example data), `orchestrator/src/index.ts` for `/health`

### W1-2: Compute the Phase 1 view model

- **Area:** `area:console`
- **Expected tier:** 1, because it changes `console/src/**` and `console/test/**` (2 without operator task 1)
- **Run profile:** `standard-high`, because the forecast and feed-state rules are easy to get subtly wrong
- **Data change:** none
- **Blocked by:** W1-1

**Background.** Pure functions from the three route responses to what each section shows (`console/design/screens/phase-1.md`). The spend day is the UTC day, because the coordinator totals and resets per UTC day (ADR-005). The likely wrong turn is forecasting to local midnight. Wave rules above apply.

**Tasks**

- [ ] Waiting: order blocked, approval, failed; oldest first within each; add a queue-paused item when `spend.paused` and `queuedBehindSpend > 0`.
- [ ] Runs: newest first by start time.
- [ ] Spend: burn rate from the last full hour of `hourly`; forecast at `resetsAt`; pause time and time left when the forecast passes the limit, else "within limit today"; caution at 80% of the limit; when `paused`, "paused · resets <time>".
- [ ] Cost check: per-run costs today must sum to `todayUsd` within one cent; when they don't, return both and a flag.
- [ ] Feed state: live until 30 seconds pass without a successful fetch, or until `generatedAt` is more than 3 minutes old; then lost with the time since the last fresh data. A stopped dispatcher on the snapshot feed leaves its last files in place, so a stale `generatedAt` is the only sign.
- [ ] Pause: when `pause` is set, a waiting item naming the reason, since when and the note; replaces the queue-paused item for `spend`.
- [ ] Tests for each rule, using W1-1's fixtures.

**Acceptance**

```bash
make -C console check
```

- The working fixture gives a forecast of $103 and a pause at 19:37 UTC, 5h 17m left.

**References:** spec 0002 (Phase 1), `console/design/screens/phase-1.md`, `console/design/components/EnvelopeDial.md`, ADR-005 (daily spend)

### W1-3: Render the Phase 1 components

- **Area:** `area:console`
- **Expected tier:** 1, because it changes `console/src/**` and `console/test/**` (2 without operator task 1)
- **Run profile:** `standard-high`, because it's eight components, each with several states
- **Data change:** none
- **Blocked by:** W1-2

**Background.** Render functions that return DOM nodes using `components.css` classes, for AlarmCard, StatusGlyph, IssueToken with its hover card, Key (link-out), FeedStatus, LogStep, BulletBar and Stop (visual states only; W1-7 wires it). Match `console/design/reference/` for copy and structure. The likely wrong turn is `innerHTML` with run data: titles and questions are written by agents, and a script injected into this page could call the stop route. Set text with `textContent` only. Wave rules above apply.

**Tasks**

- [ ] Each component per its spec in `console/design/components/`, taking view model types from W1-2.
- [ ] All data text through `textContent`; links only to `https://github.com/` or the run's `logUrl`.
- [ ] AlarmCard: blocked, approval, failed and queue-paused, with their link-outs. No answer chips in Phase 1 (Gaps, below).
- [ ] Stop: idle, holding with a percentage, stopping, stopped, as markup and ARIA state.
- [ ] Tests rendering each component state with happy-dom, including a title containing `<script>`, which renders as text.

**Acceptance**

```bash
make -C console check
```

- A run titled `<img src=x onerror=alert(1)>` renders as that literal text.

**References:** `console/design/components/`, `console/design/reference/`, spec 0002 (Shared patterns)

### W1-4: Render the spend gauge

- **Area:** `area:console`
- **Expected tier:** 1, because it changes `console/src/**` and `console/test/**` (2 without operator task 1)
- **Run profile:** `standard-high`, because the dial and runway faces are SVG geometry
- **Data change:** none
- **Blocked by:** W1-2

**Background.** The `EnvelopeDial` spend gauge, both faces, and the pager's collapsed strip (`console/design/components/EnvelopeDial.md`, `phase-1.md` section 3). The runway's cone needs the hourly series; when `hourly` is `null`, draw the projection without the cone. Wave rules above apply.

**Tasks**

- [ ] Dial face: needle, forecast pointer, readouts, forecast chip, runway line, zones from the view model.
- [ ] Runway face: today's line, the dashed projection, the cone from hourly variance, the caution and limit bands, the crossing marker.
- [ ] The Dial/Runway toggle (`oc-seg`), with the choice saved to local storage inside try/catch; Dial when storage fails.
- [ ] The pager strip: spend and limit, bullet bar, runway line, burn rate and forecast.
- [ ] The paused-for-spend state.
- [ ] Tests for each face with the working and paused fixtures, and with `hourly` null.

**Acceptance**

```bash
make -C console check
```

- With the working fixture, the dial reads $41.20, the chip "◇ $103 by 24:00 UTC" and the runway line "pauses 19:37 · 5h 17m".

**References:** `console/design/components/EnvelopeDial.md`, `console/design/components/BulletBar.md`, `console/design/reference/desktop.dc.html`, `desktop-states.dc.html`

### W1-5: Build the control room screen

- **Area:** `area:console`
- **Expected tier:** 1, because it changes `console/src/**` and `console/test/**` (2 without operator task 1)
- **Run profile:** `standard-high`, because it adds the app shell every screen uses: refresh loop, feed state and layout switch
- **Data change:** none
- **Blocked by:** W1-3, W1-4

**Background.** The 1440px screen: header, banner row, then Waiting on you (400px), Runs (fluid) and Spend today (320px), as in `desktop.dc.html` and `desktop-states.dc.html`. No tabs, line view or run panel. Wave rules above apply.

**Tasks**

- [ ] `src/app.ts`: fetch the three read routes every 15 seconds, build the view model, render; the pager layout below 760px wide (`matchMedia`), rendered by W1-6.
- [ ] Header: product name, repos and active milestones, slots, merged today, feed status, operator login.
- [ ] Banner row for queue paused for spend and for feed lost.
- [ ] Runs table per `phase-1.md`: columns, 52px running rows, "▲ escalated", stopped-by in the profile column, "6 more today" past the cutoff.
- [ ] Hover card on hover and on keyboard focus.
- [ ] Feed lost: stale values struck through, cards desaturated (`oc-degraded`), "running?", nothing blanked.
- [ ] Tests rendering each fixture, and feed lost after 30 seconds without a fetch.

**Acceptance**

```bash
make -C console check
```

- With the working fixture, the page shows 3 waiting items, 7 runs and $41.20 on the gauge.

**References:** `console/design/screens/phase-1.md`, `console/design/reference/desktop.dc.html`, `desktop-states.dc.html`

### W1-6: Build the pager screen

- **Area:** `area:console`
- **Expected tier:** 1, because it changes `console/src/**` and `console/test/**` (2 without operator task 1)
- **Run profile:** `standard-medium`, because the shell and components exist and the layout is specified
- **Data change:** none
- **Blocked by:** W1-5

**Background.** Below 760px the console renders the pager: one column, the three sections stacked, spend as the strip (`pager.dc.html`, `pager-states.dc.html`). It is its own layout, not the desktop one squeezed (spec 0002, Avoid). Wave rules above apply.

**Tasks**

- [ ] The pager layout from the same view model.
- [ ] Running rows expanded with links and Hold to stop; other rows on one line.
- [ ] The healthy state, "Line running normally", with the merged-today line.
- [ ] Feed lost as on desktop.
- [ ] Tests for the working, healthy and stopped fixtures in the pager layout.

**Acceptance**

```bash
make -C console check
```

- On the deployed console at 390px wide, the page has no horizontal scroll and each Stop is at least 44px high.

**References:** `console/design/screens/phase-1.md`, `console/design/reference/pager.dc.html`, `pager-states.dc.html`, spec 0002 (Two products)

### W1-7: Wire Stop to the orchestrator

- **Area:** `area:console`
- **Expected tier:** 1, because it changes `console/src/**` and `console/test/**` (2 without operator task 1)
- **Run profile:** `standard-high`, because it's the console's only action and must fail safe
- **Data change:** none
- **Blocked by:** W1-6

**Background.** Hold 1.5 seconds to fill the ring, then one `POST` to the stop route (ADR-010), then the stop steps from `/api/runs` until the run reads `stopped` (`console/design/components/Stop.md`). It builds against the contract; end to end it needs H-4. Stop keeps working when the feed is lost. Wave rules above apply.

**Tasks**

- [ ] Render Stop only when `factory.stopAvailable` is true. On the snapshot feed no Stop control appears.
- [ ] Press-and-hold with pointer and keyboard (Space or Enter held); releasing early sends nothing.
- [ ] One `POST` with `Content-Type: application/json` and body `{}`; poll `/api/runs` every 2 seconds while stopping.
- [ ] Show the stop steps as they arrive, then who stopped it and when.
- [ ] While the feed is lost, Stop still sends, and shows "confirms when the feed returns" until the run reads `stopped`.
- [ ] A failed request shows the error and leaves the row running.
- [ ] Announce each state through an `aria-live` region.
- [ ] Tests with fake timers: a 1-second hold sends nothing, a 1.5-second hold sends exactly one request, a repeated hold on a stopping run sends nothing, a 500 leaves the row running.

**Acceptance**

```bash
make -C console check
```

- Holding Stop on a testbed run from the deployed console ends it, and the PR shows "Stopped by" the operator.

**References:** ADR-010, `console/design/components/Stop.md`, spec 0002 (Stop, hard constraint 4), #11

### W1-8: Serve the routes to Claude as an MCP server

- **Area:** `area:console`
- **Expected tier:** 1, because it changes `console/mcp/**` and `console/test/**` (2 without operator task 1; add `console/mcp/**` to that task's tier 1 list)
- **Run profile:** `standard-medium`, because it wraps W1-1's client and W1-2's view model in five tools
- **Data change:** none
- **Blocked by:** W1-2, H-5

**Background.** ADR-012: a stdio MCP server the operator runs on a laptop, so Claude can answer "what needs me" and "why is nothing running" from the same routes the screens read. It is read-only. On the snapshot feed the laptop's tailnet login is the only access control; the orchestrator feed's Access token is a later issue. Wave rules above apply.

**Tasks**

- [ ] `console/mcp/index.ts`: takes `--base <url>`, repeatable, one per source, path included (`https://host/<source>/`). Adds a trailing `/` when missing, so `api/waiting` resolves under the path. Tools take an optional `source` (the base's last path segment, or `default` at `/`) and report every source when it's omitted. Fetches with W1-1's client, so a malformed response is an error, never partial data.
- [ ] Tools, each returning short text plus the route data as structured content:
  - `waiting`: W1-2's ordered waiting items, each with its link.
  - `runs`: runs from the last 24 hours, newest first.
  - `spend`: today against the limit, the forecast and the reset time.
  - `why_idle`: one answer, checked in this order: feed stale (`generatedAt` over 3 minutes old), `pause` with its reason and note, every slot used, else each queued issue with its reasons.
  - `history`: takes `days` (default 14) and an optional `source`; calls `api/history` and answers with totals and the rows, for questions like "cost per merged PR over the last two weeks". A 404 means the feed keeps no history: say so, don't treat it as an error.
- [ ] No tool writes. No stop tool in Phase 1.
- [ ] Tests against W1-1's fixtures: `why_idle` on the operator-paused fixture names the note; on a fixture with `generatedAt` an hour old it says the feed is stale; `history` on a two-source fixture totals cost and merges, and on a 404 says the feed keeps no history. Add a `History` fixture to W1-1's set.
- [ ] `console/README.md`: `claude mcp add <name> -- node console/dist-mcp/mcp.js --base <url> [--base <url>]`.

**Acceptance**

```bash
make -C console check
```

**References:** ADR-012, W1-1, W1-2

### W1-9: Pause and resume a source, and show combined feeds

- **Area:** `area:console`
- **Expected tier:** 1, because it changes `console/src/**` and `console/test/**` (2 without operator task 1)
- **Run profile:** `standard-high`, because it adds two writes and a second layout, and both must fail safe
- **Data change:** none
- **Blocked by:** W1-7; the Claude Design screens for the Pause and Resume control and per-source panels (Gaps, ADR-013)

**Background.** ADR-013: Pause and Resume are queue actions per source, press-and-hold like Stop, shown only when `factory.controls` says so. On a combined feed each source gets its own panel with its own spend, slots, pause and feed-lost state. Wave rules above apply.

**Tasks**

- [ ] Pause and Resume as press-and-hold controls, reusing W1-7's hold. One `POST api/pause` or `api/resume` with `{ source, reason }`. Resume first shows the current pause: reason, `by` and since when.
- [ ] Show pausing or resuming until `factory.pause` changes, then "paused by <by>" or "resumed". A rejected request shows the error and changes nothing.
- [ ] Combined feed: one panel per entry in `factory.sources`, each with its own feed-lost state from `stale`. Waiting items and runs show their `source`. Cross-source figures name any stale source they leave out.
- [ ] Fixtures: a combined feed with two sources (one paused by an operator, one stale), and a single-source feed with `controls` true.
- [ ] Tests with fake timers: a short hold sends nothing; a full hold sends exactly one request; a 403 leaves the state unchanged; a stale source doesn't mark the other stale.

**Acceptance**

```bash
make -C console check
```

**References:** ADR-013, W1-7, spec 0002 (constraints 1 to 4 and 7)

## Gaps

Things the console needs that the dependencies or the design don't provide. None of them widens #9 to #13 here; the operator decides each one.

**In #9 to #13 and workflow-loop W1-4:**

1. **Workflow-loop W1-4 isn't an issue yet.** That plan's issues haven't been created, so H-3 can't link to it as "blocked by". Recommended: create workflow-loop wave 1's issues before this plan's.
2. **Live cost of a running run** (W1-4, #10). Both record cost when the run ends. Running rows, budget use and the burn rate need it during the run. ADR-005 already has the outbound handler report spend to the coordinator, so the data exists in #13. Recommended: W1-4 records cost and token use as it accrues.
3. **Hourly spend series** (#13). The coordinator totals per UTC day but keeps no series. The runway chart and the burn rate need one. Recommended: #13 keeps per-hour totals for the current day.
4. **Stop steps and who stopped** (#11, W1-4). Neither records stop steps with times, `stoppedBy` or `stoppedAt`. H-4 adds them for console stops only; a label stop wouldn't show them. Recommended: #11 records them for every stop.
5. **One Access application for logs and the console** (#10). #10 serves logs "behind Cloudflare Access" but doesn't say on which hostname or that the Worker verifies the JWT. Recommended: #10 serves logs under `/api/` on the console's hostname and uses H-2's verifier, so one Access application and one check cover both.
6. **A run index by time** (W1-4). W1-4 reports per milestone; the runs route needs every run in the last 24 hours across repos. H-3 can scan run records while there are few; past that, W1-4 needs an index.

**In the design (changes go through Claude Design):**

1. **Answer chips can't pre-fill a GitHub reply.** GitHub has no URL that pre-fills a comment on an existing issue or PR, and the handoff note format (`standards/agent-instructions.md`) has one recommended answer, not a list of choices. Recommended: drop the chips from Phase 1; Reply in GitHub stays.
2. **"By 24:00" and "resets 00:00" assume local midnight.** The coordinator's day is the UTC day (ADR-005). Recommended: the chip and reset line show UTC ("by 24:00 UTC"), as W1-2 and W1-4 do; or ADR-005 moves to the operator's time zone.
3. **No state for a missing PR audit.** Approval cards show an audit result, but the PR audit (#21) isn't built. Recommended: a "no audit" state on the approval card.
4. **The reply link for a blocked run with no PR.** `phase-1.md` links to an issue comment when there's no PR. The agent instructions always put the handoff note on the PR, so that case shouldn't occur. No change needed unless #11 allows a block before the first push.

**From ADR-012 (two feeds):**

1. **The contract has a second producer.** Recommended: after the wave, `console/src/api.ts` becomes the contract's single typed source and this section points at it, so both feeds build against the same file.
2. **The spend day differs by feed.** The coordinator uses the UTC day (ADR-005); a local dispatcher may use the local day. W1-2 already forecasts to `resetsAt`, so labels should come from `resetsAt`, not a fixed "24:00 UTC".
3. **Stop on a local host.** Not in Phase 1. It needs a process that reads the tailnet identity and hands the request to the host's dispatcher, with its own ADR.

**From ADR-013 (pause, resume and combined feeds):**

1. **The design has no Pause or Resume control and no per-source panel.** Wave issues can't edit `console/design/`. Recommended: Claude Design adds both, on the pager and the control room, before W1-9 is dispatched.
2. **The orchestrator has no operator pause.** Its feed sets `controls` to false until a human-authored issue adds one; the coordinator's spend pause is a different mechanism.
3. **W1-8's MCP server stays read-only.** Pause and resume through MCP would need a confirmation step; not in Phase 1.

**From #123 (history records):**

1. **The orchestrator doesn't write these records yet.** Its run state, PR records and spend ledger hold most of the fields, so writing a record at each run's end, each PR's close and each pause needs a human-authored orchestrator issue, with an export route behind `/api/history`. Until then, the orchestrator's feed answers `/api/history` with 404, as the contract allows.
