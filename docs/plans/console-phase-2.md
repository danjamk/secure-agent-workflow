# Plan: Operator console, Phase 2 (the factory floor cockpit)

Status: Draft · Date: 2026-12-04 · Spec: [0002](../specs/0002-operator-console.md) · ADRs: [012](../adr/ADR-012-console-feeds.md), [013](../adr/ADR-013-console-pause-resume.md) · Follows: [console-phase-1.md](console-phase-1.md) · Epic: #35 · Concept: the operator's sketch (2026-12-04) and the concept page built from it

## Summary

Phase 1 built one screen per device for one factory. The console now watches a whole host: on klondike, three dispatchers (the kit and Acme in the `butterfly` account, this repo in `factory`) plus repos with no dispatcher. Phase 2 reshapes it into a **cockpit**:

1. **Scope chips** on top: All, then one per project (Kit, Acme, Console). Everything below follows the chip.
2. **The cockpit band:** counts of work waiting on the operator, running and queued, as big figures and one horizontal bar, with a thin bar per repo; a spend dial; the last 24 hours (PRs merged, runs finished, spend, sent back); a "History and trends" link.
3. **Three short card stacks:** Waiting on you, Running, Recent. Waiting cards carry an action label with its own colour (MERGE, ANSWER, HANDS-ON, UNSTICK, DEPLOY, PLAN). Hands-on and deploy cards say "Command on `<account>`" with one Copy button that copies every line; the commands themselves aren't shown. On a phone the stacks become tabs, Waiting first.
4. **History is a drill-down page,** not blended into live state: the same chips, a 7, 30 or 90-day range, and trend tiles.

The work spans three repos. Each owns its part and stays the only writer of its data (ADR-013):

| Part | Repo | Issues | Who |
| --- | --- | --- | --- |
| Design: mock the cockpit, cards and phone tabs | this repo, `console/design/` | 1 operator task | The operator, in Claude Design |
| Feed: action labels, commands, deploy detection, last 24 hours, wait records | diligence-kit, `tools/dispatch` (always-review) | K-1 to K-4 | Kit dispatcher; the operator merges |
| Aggregator: pass the new fields through, totals across sources, projects, history | devbox | D-1, D-2 (plus #87, started) | The devbox session |
| Console: Wave 3 | this repo, `console/` | C-1 to C-6 | `factory` dispatcher |

The `factory` dispatcher runs code copied from the kit's (devbox ADR-014), so K-1 to K-4 reach this repo's feed when that copy is refreshed.

### Decisions this plan records (operator, 2026-12-04)

| Decision | Choice |
| --- | --- |
| Board shape | No kanban board. Cockpit on top, three card stacks below |
| Scope | Chips by project; each card shows its account |
| Queued | One count; the ready and held split shows in the per-repo bars |
| Phone | Tabs: Waiting, Running, Recent, Waiting first |
| Action labels | A colour per type: MERGE green, ANSWER blue, HANDS-ON purple, UNSTICK red, DEPLOY teal, PLAN amber. The yellow left edge still marks every waiting card |
| Commands | Hidden on the card: "Command on `<account>`", a line count and one Copy button for all lines |
| History | A separate page, opened from the cockpit |
| Design | Claude Design mocks the layout before Wave 3 |

On 2026-12-05 the operator added **Retry** (C-8): a press-and-hold button on a waiting card that sends a reviewed PR back to its agent with the review's findings, shown only when the item's source offers it. Merge and Close stay manual, as links to the PR on GitHub. The source does the retry. The console only asks, as it does for Pause and Resume (ADR-013).

## Contract changes

All additions are **optional fields**, so today's feeds still validate (the console's checks ignore unknown fields and treat missing optional ones as absent) and each repo can ship on its own. A change goes through a PR to this plan first.

```ts
// GET /api/waiting: each item gains
actionKind?: "merge" | "answer" | "hands_on" | "unstick" | "deploy" | "plan";  // `action` stays the #216 {verb, text, then} object
command?: { account: string; host: string; lines: string[] } | null;  // hands_on and deploy
// Without `actionKind`, the console derives it: approval → merge, blocked → answer, failed → unstick.
// `action.verb: "retry"` marks a PR the review sent back, which the source can hand to its agent again (C-8).

// GET /api/factory gains
last24h?: { merged: number; runsFinished: number; sentBack: number; failed: number; costUsd: number };
projects?: Array<{ key: string; label: string; repos: string[] }>;  // combined feed only; chip order
controls.check?: boolean;  // already sent by the kit dispatcher (diligence-kit #240)
controls.retry?: boolean;  // the source serves POST api/retry (devbox #108, and the kit dispatcher's matching change)

// POST /api/retry, only when the item's source has controls.retry true (C-8).
// Body { source?: string; pr: number }, Content-Type: application/json. source is required on a
// combined feed and ignored on a single-source one, as for api/pause.
// 202 { requestId: string; state: "retrying" }. A PR that isn't waiting with action.verb "retry" is 409,
// and nothing changes.

// Each source's history log gains one record type
type WaitRecord = { schema: "wait-record/1"; source: string; repo: string; issue: number;
                    action: string; since: string; endedAt: string; endedBy: string | null };
```

`GET /api/history` (devbox) adds per-day "time waiting on the operator" (median and total, from wait records) next to its runs and merges.

## Operator task: the design

Before C-2 is dispatched: in Claude Design, mock `console/design/screens/phase-2.md` from the concept page. It covers the desktop cockpit, the 720px (iPad beside a chat) and 390px (phone) layouts, the six action colours (checked for contrast in both themes), a waiting card with Copy, and the history page. Add any new tokens to `console/design/`. C-1 doesn't wait for it.

## diligence-kit issues (tools/dispatch, always-review)

### K-1: Label each waiting item with its action, and carry hands-on commands

- **Area:** `area:dispatch` · **Run profile:** `standard-high` · **Expected tier:** 2

**Background.** Today a request to run something by hand looks like any other block (kit #219's measurement). The console needs to know what kind of action each item is, and for hands-on items, which account and which commands.

**Tasks**

- [ ] `action` on every waiting item: approval → `merge`, failed or `needs-operator` → `unstick`, blocked → `answer`, or `hands_on` when the handoff note has a command block (below).
- [ ] The handoff note format in `AGENTS.md` gains an optional hands-on block: a line `Run as: <account> on <host>`, then one fenced `bash` block. The dispatcher parses it into `command` and rejects (keeps as `answer`) a block without an account.
- [ ] Never put a secret, a token or an `op://` value into `command`; a block containing one is kept as `answer` and logged.
- [ ] Tests: each mapping; a hands-on note with and without `Run as`; a block containing a secret reference.

### K-2: Raise a deploy item when merged dispatcher code isn't running

- **Area:** `area:dispatch` · **Run profile:** `standard-medium` · **Expected tier:** 2

**Background.** After a `tools/dispatch` merge the operator pulls and restarts by hand. On 2026-12-04 it wasn't clear whether a restart had picked up #236.

**Tasks**

- [ ] Each pass, compare the running app's commit with the newest `main` commit that touched `tools/dispatch/`. When `main` is ahead, add one waiting item: `action: "deploy"`, `command: {account: <this account>, host, lines: ["cd <repo checkout> && git pull && dx restart"]}`, with the merged PRs listed.
- [ ] It clears on its own after the restart.
- [ ] Tests: ahead, equal, and `main` unreachable (no item, logged).

### K-3: Send the last 24 hours in the feed

- **Area:** `area:dispatch` · **Run profile:** `standard-medium` · **Expected tier:** 2

- [ ] `factory.last24h` from the history log: PRs merged, runs finished, PRs sent back, runs failed, cost. Rolling 24 hours, not the spend day.
- [ ] Tests against a fixture log.

### K-4: Record how long each item waited on the operator

- **Area:** `area:dispatch` · **Run profile:** `standard-medium` · **Expected tier:** 2

- [ ] When a waiting item leaves the list (merged, answered, label removed), write a `wait-record/1` line to the history log with its action, `since` and `endedAt`.
- [ ] Tests: an item that clears writes one record; an item still waiting writes none; a restart doesn't duplicate or lose one.

## devbox issues

### D-1: Pass Phase 2 fields through the aggregator, with projects and totals

- [ ] Pass `action` and `command` through `/api/waiting` untouched.
- [ ] `factory.last24h` on the combined feed: the sum across sources; each entry in `sources` keeps its own.
- [ ] `factory.projects` from a config list (key, label, repos), defaulting to one project per repo with a dispatcher; the console's chips follow it.
- [ ] Pass `controls.check` through per source.

### D-2: Add waiting time to the history route

- [ ] `/api/history` adds per-day median and total wait time per source and repo, from `wait-record/1` lines, alongside runs and merges.

(#87, the `POST /api/check` route, is already started.)

## Wave 3: The factory floor cockpit

Milestone: `Wave 3: Factory floor cockpit`

**Operator tasks before dispatch:** the design task above, before C-2.

**Runs:** one at a time (all `area:console`). Recommended cap: 1.

**Done when:** on klondike's `/all/`, the cockpit, the three stacks and the history page render from live feeds on desktop, at 720px and at 390px; scope chips filter everything; Copy on a hands-on card puts every line on the clipboard; feeds without the Phase 2 fields still render, with derived action labels and no 24-hour panel.

**Rules for every issue in this wave** (repeated in each issue): Phase 1's four rules (only `console/`, never `console/design/`, no new dependency, feed-agnostic, no approve or merge in the console), plus: every Phase 2 field is optional; a feed without it must still render.

| # | Issue | Profile | Blocked by |
| --- | --- | --- | --- |
| C-1 | Contract and view model: the optional fields above in `api.ts` and its checks; derive `action` when missing; scope filtering; per-repo counts; fixtures with and without Phase 2 fields | standard-high | — |
| C-2 | The cockpit band: scope chips, the work bar with counts and per-repo bars, the spend dial, the 24-hour panel, the history link | standard-high | C-1, design |
| C-3 | Waiting cards: action label and colour, one line of reference and age, one primary button, and Copy for commands ("Command on `<account>`", line count, "Copied") | standard-high | C-1, design |
| C-4 | Running and Recent cards, shorter than today's; Stop stays press-and-hold on running cards | standard-medium | C-1, design |
| C-5 | Layout: three columns on desktop, tabs below 700px with counts and Waiting first; 44px targets throughout | standard-medium | C-2, C-3, C-4 |
| C-6 | The history page: same chips, 7, 30 or 90 days, tiles for merged per day, runs per day, start to merge, waiting on the operator, first-pass merges, spend per merge | standard-high | C-1, D-2 |
| C-8 | Retry: on a waiting card whose `action.verb` is `retry`, when its source has `controls.retry`, a press-and-hold Retry button like Pause, with the line "Send back to the agent with the review's findings". One `POST api/retry {source, pr}`; the card shows "retrying" until the PR leaves the waiting list or comes back with a later `since`. Merge and Close sit next to it as links to the PR on GitHub. Without `controls.retry`, the card keeps its link-out button | standard-high | C-3 |

#179 (Refresh and Check now) joins this milestone, and its controls land in C-2's header. #108 (the readable transcript) stays outside the wave.

## Gaps

1. **Repos with no dispatcher** (devbox, claude-shared) aren't on the cockpit. Showing them would mean the aggregator reading GitHub for open PRs and issues waiting on the operator, read-only. Recommended: a later issue, after Wave 3.
2. **The PLAN action has no producer yet.** A dispatcher could raise it when its open milestone has nothing startable and nothing running. Recommended: add it to K-1 once the cockpit shows the others.
3. **Copy on iOS** needs the page served over HTTPS, which `tailscale serve` does. A failed copy falls back to "Select text" with the lines shown.
4. **Commands are run by hand.** The console only copies them; it never runs anything (ADR-010's limit on console authority stands).
5. **Retry is a write the console asks for, not one it does.** The source checks who asked and runs the retry, as for Pause and Resume (ADR-013). A source without `controls.retry` never shows the button, and Merge and Close stay on GitHub.
