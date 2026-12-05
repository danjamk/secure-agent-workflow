# Phase 2 screens: the factory floor cockpit

One page per device size, plus History. Phase 2 watches several dispatchers on one host (plan `docs/plans/console-phase-2.md`, issue #182). The page answers, in this order: what needs me, what's running, what just finished. The artboards are in `../reference/`; open one in a browser, add `?theme=light` for the light theme and `?tab=running` or `?tab=recent` for a phone tab.

| Artboard | Shows | Widths to check |
| --- | --- | --- |
| `phase-2-cockpit.html` | Header, scope chips, cockpit band, the three card stacks, the deploy panel with one ready row | 1440, 720, 390 |
| `phase-2-deploy.html` | Deploying (step 4 of 6) with Update all being held; rolled back, deployed and failed end states; collapsed panel; deployer without access | 1440, 390 |
| `phase-2-history.html` | History, scoped to Kit and filtered to one repo, 30-day range | 1440, 720, 390 |

Build against `tokens.css` and `components.css` (the Phase 2 section). Component specs: `ScopeChips`, `WorkBar`, `ActionLabel`, `StackCard`, `CopyCommand`, `DeployPanel`, `TrendTile`, and the compact form in `EnvelopeDial`.

## Rules that hold everywhere

- **Yellow means waiting on me, and nothing else.** `needs` marks the left edge of every waiting card, the Waiting segment of the work bar and the per-repo bars, the waiting count on scope chips and on the phone tab. No other element uses it: the spend dial's near-limit band is red, history charts are neutral, and the PLAN label is orange.
- **Shape before colour.** Every action label is a word, every Recent badge is a word, every deploy state has a glyph and a word. Colour confirms.
- **Dark means normal.** A healthy floor shows grey counts, blue running dots and no yellow.
- **No secrets, no commands on screen.** Hands-on and deploy cards say which account and how many lines, never the lines.
- **The console never approves, merges or runs a command.** Merge, Reply and Open links leave for GitHub (`↗`). Copy puts text on the clipboard. Deploy goes through the deployer (devbox#95), held like Stop.
- **Every Phase 2 field is optional.** A feed without one still renders: derived action labels, no 24-hour panel, no deploy panel, no version.

## Layout

| Width | Cockpit band | Card stacks |
| --- | --- | --- |
| 1100px and up (Mac) | One row: Work (fluid), Spend (232px), Last 24 hours (276px) | Three columns: Waiting, Running, Recent |
| 700 to 1099px (iPad beside a chat, ~720px) | Work full width; Spend and Last 24 hours side by side under it | Two columns: Waiting on the left; Running above Recent on the right |
| Under 700px (iPhone, 390px) | One column: Work, a spend strip, Last 24 hours as one row of four figures | Tabs: Waiting, Running, Recent, with counts. Waiting is selected on load |

Order on every size: header, scope chips, cockpit band, card stacks, deploy panel. Targets are 44px below 1100px and on any coarse pointer; desktop rows stay at `row-dense` (28px).

The 700 to 1099px band is two columns, not three: at 720px three columns leave 210px per card, too narrow for a reference, an age and a button on one line.

## Theme

Dark and light, both from `tokens.css`. Dark is the default. The page sets `data-theme="light"` on `<html>` when the operator picks Light, or when they pick System and `prefers-color-scheme` is light. The choice (System, Dark, Light) is remembered per device; the default is System. Every text and UI pair is checked in both themes by `console/test/contrast.test.ts`.

In light, `needs` is a deep ochre (#9a7000), because a bright yellow can't reach 3:1 on white. It still reads as the warm "needs me" colour next to blue and grey.

## 1. Header

Left to right: product name, live clock, then (right-aligned) console version, feed status, Refresh, Check now, operator login.

| Item | Shows | Notes |
| --- | --- | --- |
| Clock | `14:42:07 CT`, ticking each second | Always America/Chicago, labelled CT (CDT/CST is not shown). Mono, tabular figures |
| Version | `console 0.1.84 · 4799384` | The console's own build from `/health`. When `factory.version` is present, the dispatcher's build is in the deploy panel, not here. Hidden under 700px |
| Feed status | Phase 1 `FeedStatus` | Unchanged, including feed lost |
| Refresh | `oc-key--sm` | Decision 2026-12-05: re-reads the routes, restarts the 15 s timer, disabled while in flight |
| Check now | `oc-key--sm` | Plain click (decision 2026-12-05). Scoped: with a project chip selected, checks that project's sources; with All, every source whose `controls.check` is true. Hidden when no source allows it |
| Login | `@danjamk` | The Access identity. Hidden under 700px |

## 2. Scope chips

`All · Kit · Acme · Console`, from `factory.projects`, else one chip per repo (decision 2026-12-05, `scopeChips`). The selected chip filters every count, bar, card, the deploy panel and History's default scope. Spend, slots and pause stay the factory's.

Each chip with waiting items shows a yellow square and the count (`Kit ■ 2`), so work waiting in another project is never hidden by the filter. The selection is remembered per device. Under 700px the row scrolls sideways.

## 3. Cockpit band

### Work

- **Three counts** in `readout` size (40px; 30px on the phone): **Waiting on me**, **Running**, **Queued**. Each has a swatch (yellow, blue, grey) and one sub-line: oldest waiting age, longest run, `5 ready · 2 held`. A zero count turns `text-3`.
- **One stacked bar**, 14px: yellow waiting, blue running, grey ready, hatched grey held. Segments are proportional to the counts, minimum 3px so a 1 is visible.
- **One thin bar per repo** (6px), from `repoCounts`: same segments, all bars on one scale (the busiest repo sets it), counts on the right as `waiting · running · queued` with waiting in `text-1`. Repos with nothing listed are omitted. Each row is a button: tap opens History filtered to that repo, in the current scope. Hover and focus highlight the row and show `›`.
- Top right: `4 repos · slots 3/4`.

### Spend

The compact `EnvelopeDial`: today's spend against the daily limit, labelled `SPEND / TODAY` and `API-equivalent`. A blue arc fills to spend; a faint red band runs from 80% to the limit; a red tick marks the limit; a hollow marker on the rim is the midnight forecast. Under the dial: `◦ $68 forecast by midnight` and the runway line (`within limit today`, or `pauses 19:37`, or `paused · resets 00:00`). The arc turns red past 80%. No runway toggle here; the full gauge stays a Phase 1 component.

Under 700px it collapses to a strip: `$41.20 of $75`, a bullet bar with the red band and a forecast tick, and the runway line.

### Last 24 hours

From `factory.last24h` (rolling 24 hours, not the spend day): **PRs merged**, **Runs finished** (with `1 failed` under it when non-zero), **Spend**, **Sent back**. Then the link **History and trends →**. Without `last24h` the panel is omitted and Spend widens. Under 700px the four figures sit in one row at 18px and the failed sub-line is dropped.

## 4. Card stacks

Short cards: two lines, three for Running and Recent. Each is one `oc-card`, at least 44px high, primary control on the right.

### Waiting on you

Order: the feed's `priority` when present, else Phase 1's (blocked, approval, failed; oldest first). Every card has the 4px yellow left edge.

Line 1: action label, reference (`kit PR #241`, `acme-web #88`, `Kit dispatcher`), age. Line 2: one line of context. Right: one primary control.

| Action | Label colour | Line 2 | Control |
| --- | --- | --- | --- |
| MERGE | green `act-merge` | PR title · tier · `9/9 checks` | Open PR ↗ |
| ANSWER | blue `act-answer` | The agent's question, quoted, truncated | Reply ↗ (handoff comment if no PR, else the PR) |
| HANDS-ON | purple `act-handson` | `Command on butterfly · 4 lines` | Copy |
| UNSTICK | red `act-unstick` | Failing check · runs · cost | Open PR ↗, or Open issue ↗ without a PR |
| DEPLOY | teal `act-deploy` | `Command on butterfly · 1 line · 3 PRs merged` | Copy. The reference (`Kit dispatcher`) scrolls to and highlights that row in the deploy panel when there is one |
| PLAN | orange `act-plan` | `Nothing startable and nothing running` | Open milestone ↗ |

The action comes from `actionOf` (feed `action`, else derived). Labels are tinted chips: the colour as text on its own `-bg` ground with a 35% outline. Each pair is at least 4.5:1 in both themes.

**Copy** (`CopyCommand`): copies every line of `command.lines`, joined by newlines, with no prompt characters. The button reads **Copied** with a check for 2 s, then returns to **Copy**; screen readers hear "Copied 4 lines for butterfly". If the clipboard is refused (iOS without HTTPS), the card expands to show the lines in a selectable well with **Select text**; this is the only time lines appear. The reference (`acme-api #31`) still links to the issue.

Empty: "Nothing waiting on you." with one line of context ("14 merged in the last 24 hours.").

### Running

Line 1: blue pulsing dot, reference, stage. Line 2: title. Line 3: thin budget bar (3px, blue; red from 80%) with `61% · sonnet-5.5`, and `▲` when escalated. Right: elapsed (`18m`) above **Hold to stop**, the Phase 1 `Stop` at 32px (44px on touch). Longest-running first.

Stage reads `run.stage` when the feed sends it (gap 1), else the run state.

Empty: "Nothing running", plus one line per pause, as in Phase 1.

### Recent

Line 1: badge, reference, `x ago`. Line 2: title, or the deploy line. Line 3: duration · cost. Newest first, last 24 hours, the first 8; then `15 more today · History →`.

| Badge | Style | Line 2 |
| --- | --- | --- |
| MERGED | outlined `merged` | Title |
| SENT BACK | outlined `waiting` | Title |
| FAILED | outlined `failed` | Title |
| DEPLOYED | outlined `act-deploy` | `deployed 4799384`; line 3 `healthy in 38s · @danjamk` |
| ROLLED BACK | outlined `failed` | `a51f9e3 → 9c41d2e`; line 3 the deployer's note |

Badges are outlined, not filled: done work recedes. A failure that needs the operator is also in Waiting as UNSTICK.

### Phone tabs

Under 700px the stacks become one panel with a segmented control: **Waiting ■ 6 · Running 3 · Recent 21**. 44px high, sticky at the top while scrolling the cards. Waiting is selected on load and when the page opens from a notification; the yellow square shows only when Waiting is non-zero. The selection is not remembered: every visit starts on Waiting.

## 5. Deploy panel

From `factory.deploy`. Absent field: no panel. Below the card stacks on every size.

Columns: **Component**, **Running** (short SHA), **Ready** (short SHA and `checks passed 12 min ago`), **State**, and the control. Under 1100px Running and Ready move into a sub-line under the name (`3b7e0a1 → 8f21c4d · checks passed 12 min ago`).

| State | Glyph and colour | Control |
| --- | --- | --- |
| current | hollow ring, `text-3` | none |
| ready | dot, `act-deploy` | **Hold to deploy** |
| deploying | pulsing dot, `running` | elapsed time; the steps row opens under the component |
| rolled back | diamond, `failed` | none; a note row with the deployer's reason |
| failed | diamond, `failed` | **Checks ↗** when the failure is a check |

**Hold to deploy** and **Hold to update all** use Stop's mechanics on a primary key: a 1.5 s ring fill, "Keep holding · 62%" while held, release early to cancel, Space or Enter held on the keyboard. They never use Stop's red. Update all deploys every ready row, one at a time, in table order, and reads "Hold to update all" with the count beside it (`1 ready`).

**Steps** while deploying, from `component.step`: fetching → checks verified → installing → waiting for runs → restarting → healthy. Desktop shows six segments in a row, each with the time it finished; the current one fills and names what it waits on (`kit #244 · 18m` under waiting for runs). Under 700px they stack as a list. The row is an `aria-live` region.

**End states:** "Deployed 8f21c4d at 14:31, healthy in 41s." leaves the row `current` with that note until the next feed update after 10 minutes. "Rolled back to 9c41d2e: health check failed 30s after restart." stays until a newer build is ready. Both also land in Recent.

**Collapsed:** with every row current, the panel is one line: `DEPLOYS · 4 components current · Show`. It expands on its own when any row is ready, deploying, rolled back or failed.

**No access** (`deploy.available` false): versions and states only, no hold keys, and `deploy from the host: dx deploy` in the header line.

## 6. History

A separate page, opened from **History and trends →**, from `15 more today · History →`, or from a repo bar. Back link: **← Cockpit**. Live state is not shown here.

- **Controls:** the same scope chips; a repo filter chip (`repo: kit ×`) when opened from a repo bar; a range control **7 days · 30 days · 90 days**, default 30, remembered per device.
- **Six tiles**, three columns on desktop, two at 700 to 1099px, one on the phone. Each tile: engraved label, the headline for the selected range, a comparison with the previous range of the same length, and a 14-day mini chart (always the last 14 days, so the shape stays comparable between ranges).

| Tile | Headline | Chart |
| --- | --- | --- |
| Merged / day | average, and total merged | bars; today in `text-1` |
| Runs / day | average, and total runs; `8% failed` | bars, failed part stacked in `failed` |
| Start to merge | median, issue start to PR merge | line |
| Waiting on me | median per item; total | line |
| First-pass merges | share merged without being sent back | line |
| Spend / merge | API-equivalent spend divided by merges | line |

Charts are neutral (`text-3` bars, `text-2` lines): History informs, it doesn't alarm. "Waiting on me" stays neutral too; yellow is for what waits now. A tile whose data the route doesn't send shows "Not in this feed" and no chart.

## Data each part needs

| Part | Source | Status |
| --- | --- | --- |
| Scope chips | `factory.projects`, else repos seen | In the contract (#191) |
| Counts and repo bars | `/api/waiting`, `/api/runs`, `factory.queue` via `repoCounts` | In the contract |
| Spend | `spend.todayUsd`, `limitUsd`, burn rate and forecast as Phase 1 | Built |
| Last 24 hours | `factory.last24h` | In the contract (K-3 produces it) |
| Action label, Copy | `item.actionKind` / derived, `item.command` | In the contract (K-1, K-2 produce it) |
| Running stage | `run.stage` | **Gap 1** |
| Recent deploy events | `deploy.components[].state`, `at`, `by`, `note` | Latest event per component only (gap 2) |
| Deploy panel | `factory.deploy` (devbox#95) | In the contract |
| Version | `/health` build id; `factory.version` | In the contract |
| History tiles | `/api/history` | Waiting time is D-2; the other five need fields (gap 3) |

## Gaps

1. **Run stage.** The feed has no stage for a running run. Recommended: optional `run.stage` (`implementing`, `checks`, `in review`) in the kit dispatcher, in K-1's PR. Until then the card shows the run state.
2. **Deploy history.** `deploy.components` carries one event per component, so Recent can show only the latest deploy or rollback. Recommended: accept that for Wave 3; add deploy records to the history log later if the operator misses them.
3. **History fields.** D-2 adds waiting time. Start to merge, first-pass merge rate and spend per merge need per-day values from `/api/history` too. Recommended: extend D-2 to all six tiles, since the history log already holds runs, merges and cost.
4. **PLAN has no producer** (plan gap 2). The card is designed; it appears once a dispatcher raises it.
5. **Recent count on the tab** is runs finished in the last 24 hours (`last24h.runsFinished`), not the number of cards shown. Without `last24h` it shows the number of cards.
