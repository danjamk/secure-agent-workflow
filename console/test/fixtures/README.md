# Route contract fixtures

What every console issue tests against (W1-1, `docs/plans/console-phase-1.md`). Each file is one state, holding what each route answers in it: `waiting`, `runs` and `factory`, plus `stop` (the stop route's 202 body) where a stop is under way. They follow the route contract exactly, and `test/api.test.ts` checks each one parses whole.

All times are on 2026-11-24, UTC. In every file, the runs' costs sum to `spend.todayUsd`.

| File | State |
| --- | --- |
| `working.json` | Spec 0002's example data at 14:20: waiting #48 blocked, #47 approval, #46 failed; seven runs (#40 and #41 merged, #42 and #50 running with #50 escalated, #46 failed, #47 in review, #48 blocked); $41.20 of $75, $6.40 in the 13:00 hour; slots 2 of 3; #43 and #44 queued with their reasons |
| `healthy.json` | Nothing waiting on the operator; #42 and #48 running, the rest merged |
| `paused-spend.json` | 19:40: $75 of $75 spent, the queue paused for spend until the reset, `queuedBehindSpend` 2 |
| `paused-operator.json` | A local host's snapshot feed (ADR-012): `source` and `host` set, `stopAvailable: false`, paused by the operator with a note, three queued issues with their reasons |
| `stopping.json` | The operator held Stop on #42: requested and token revoked, the sandbox not yet torn down |
| `stopped.json` | #42 stopped, every stop step done, its slot free |
| `combined-running.json` | A combined feed (ADR-013) with sources `source-b`, `factory` and `source-c`: #42 (`factory`) and #50 (`source-b`) running, and a queue with every wait reason kind, each entry tagged with its source |
| `combined-paused-source.json` | The combined feed with `source-c` paused by the operator and nothing running; the queue is `source-c`'s, each entry waiting on the pause |
| `combined-two-sources.json` | A combined feed with two sources (ADR-013): `factory` paused by `danjamk` at 14:05 ("Rotating the agent token"), and `source-b` stale since 14:10. Each has its own spend, slots and `controls`; `source-b` has #50 running |
| `controls-single-source.json` | `working` as a local host's single-source feed (`source` and `host` set) with `controls` true: the page offers Pause, and Resume once something pauses it |
| `usage-none.json` | `working` with `usage.lastLimitHit` null: no usage limit hit today (diligence-kit #214 adds `usage` and `spend.shareToday`) |
| `usage-session-hit.json` | `working` with a session-limit hit at 11:05 that resets at 16:00 |
| `usage-paused.json` | `working` with the queue paused for `usage_limit` from 14:10 until 16:00, and that hit as the last one |
| `usage-by-source.json` | `combined-running` with `spend.shareToday` across `factory` (57%), `source-b` (31%) and `source-c` (12%), and a weekly-limit hit from the day before |
| `waiting-ranked.json` | `working` with five waiting items that carry `action` and `priority` (diligence-kit 216), in feed order 4, 2, 1, 3, 5, with mixed verbs and one `then` |
| `phase2-full.json` | `combined-running` with six waiting items and every Phase 2 field (plan C-1): one item per `action` (answer, merge, unstick, hands_on, deploy, plan), a `command` on the hands-on and deploy items, `last24h` on the factory and each source, `projects` (Factory, Reference build, Testbed), `controls.check`, `version` and a `deploy` panel with a ready, a current and a rolled-back component |
| `phase2-absent.json` | The same data with none of those fields, as a feed from before Phase 2 sends it |
| `idle-empty-queue.json` | A single-source feed with nothing running and an empty queue |

Names in them are placeholders: `source-b` and `source-c` stand for two other hosts' sources on a combined feed. `reference-build` stands for the reference build's repo, and `factory` on `devbox` for a local host's source.
