# Phase 3 screens: one screen

The dashboard fits one laptop window with no page scroll, and has its own phone layout. It replaces the cockpit band, the three card stacks and the deploy panel of `phase-2.md`. History, the themes and everything this file doesn't mention stay as Phase 2 has them. Plan: `docs/plans/console-phase-3.md`.

The artboards are in `../reference/`. They're static and use sample data; open one in a browser. Match them for layout and copy, and build with the tokens and classes, not their inline styles. They're drawn in the dark theme; the light theme comes from the same tokens.

| Artboard | Shows | Size |
| --- | --- | --- |
| `phase-3-desktop.html` | Busy day, 20 projects | 1280×800 |
| `phase-3-desktop-quiet.html` | Quiet day, 4 projects | 1280×800 |
| `phase-3-desktop-by-project.html` | By project open | 1280×800 |
| `phase-3-desktop-updates.html` | The updates side panel | 1280×800 |
| `phase-3-desktop-project.html` | The side panel for one project | 1280×800 |
| `phase-3-desktop-runs.html` | The runs side panel | 1280×800 |
| `phase-3-phone-waiting.html`, `-running`, `-queued` | The Now tab and its three lists | 390×844 |
| `phase-3-phone-spend.html`, `-updates` | The other two tabs | 390×844 |
| `phase-3-phone-quiet.html` | Quiet day | 390×844 |

## Words on screen

| Use | Not | Meaning |
| --- | --- | --- |
| Project | source, scope | One repo, by its name, or the entry `factory.projects` gives it |
| Account | workspace | The account a project runs in. It only groups the Project menu |
| Can't start yet | held | Queued, and blocked by anything other than a full set of slots |
| Update | deploy | Installing a newer build of a factory component |

Times are in the operator's local time zone. Versions never show a commit hash.

## Layout

| Width | Layout |
| --- | --- |
| 1100px and up | Header; a top row of two panels; below it Waiting on you (left, 1.35fr) and Versions and updates above Running (right, 1fr). The page fills the window and doesn't scroll from 700px high; a list that doesn't fit scrolls inside its own panel. Below 700px high the page scrolls |
| 700 to 1099px | The same parts with a page scroll: Work at full width, then Spend and Work done at full width, then the two columns. 44px targets. There's no artboard for this width |
| Under 700px | The phone layout below |

An empty panel shrinks to its header. It never reserves space.

## Header

Product name, the Project menu, feed status with the time of the last update, Check now.

- **Project menu:** a native `select`. `All (20)` first, then one option group per account, projects by name inside it. Without an account in the feed, one flat list. It replaces the scope chips, and it filters the counts, bar, lists, work done and dispatcher updates. Spend stays the factory's. The choice is remembered per device under the existing scope key.
- A project with nothing in progress is still in the menu.
- Feed lost, master caution, the pause banners and the sign-in and error states keep their Phase 2 behavior, and sit between the header and the top row.

## Top row, left: work now

- Three counts: **Waiting on you**, **Running**, **Queued**, with a sub-line: `oldest 8h`, `longest 31m`, `1 ready, 9 can't start yet`.
- One stacked bar: `oc-fill--needs`, `--running`, `--queued` (ready) and `--held` (striped, can't start yet).
- One line that explains the stripes by cause, largest first, leaving out causes with a zero count: `Striped: can't start yet. 6 wait for you, 1 for a run to finish, 2 are in a paused project.`

| First reason that applies | Counts as |
| --- | --- |
| The project is paused | in a paused project |
| `spend` | over the daily limit |
| `blocker` that names an item in Waiting on you | wait for you |
| `blocker`, any other | wait for other work |
| `area_lock` | for a run to finish |
| anything else | for another reason |

- **By project** is a disclosure, closed on load. Open, it lists each project that has work, is paused or has stopped reporting, with its bar on one shared scale and one state: `no report for 9m`, `paused`, `needs you`, `running` or `queued`, the first that applies. The rest are one line: `14 quiet: …`. A row opens that project's side panel. The list scrolls inside 176px.

## Top row, right: spend and work done

- The dial shows today's spend, the limit, the forecast marker and `About $68 by midnight`. When spend is paused, the line says when it resumes.
- **Work done** has a period control: Today, 7 days, 30 days. Today is the default on every visit. Six figures: runs, merged, sent back or failed, average cost per run, average time per run, cost per merge. All come from `/api/history`, so the three periods are counted the same way. A figure the feed doesn't send, or one that would divide by zero, shows `–`. A feed with no history route shows the dial alone.
- **See the runs** opens the runs side panel.

## Waiting on you

One list, in the feed's order. The first row is open on load; one row is open at a time. A row shows the action label, the reference with its number, its age, the title or the agent's question, and one button.

| Action | Button | Facts when open |
| --- | --- | --- |
| MERGE, PLAN | Open PR ↗ (Open milestone ↗ for PLAN) | Checks, Risk (the tier line), Files (two, then `and 2 more`), Merging starts |
| ANSWER | Reply ↗ | Question in full, Holding up |
| HANDS-ON, DEPLOY | Copy command | Run as (`butterfly on klondike, 2 lines`), After that |
| UNSTICK | Open PR ↗, or Open issue ↗ | Failed check, with runs and cost |

- **Merging starts** and **Holding up** list queued issues whose `blocker` reason names this item's issue or PR in the same repo.
- A fact with no data is left out.
- Command lines stay off the screen, as in Phase 2.

## Running

`3 of 8 slots` in the header. Each run has the project and number, stage, elapsed time, title, and its budget share with a bar that turns red from 80%. Longest-running first. Where the feed has Stop (`stopAvailable`), the row opens to show **Hold to stop** with its steps.

## Versions and updates

Three rows. Each has `Running <version> · <time>` and, when a newer build is ready, `Ready <version> · <time>` and a hold button.

| Row | What it covers | Button |
| --- | --- | --- |
| Dispatchers | Every deploy component with a `source`. The running line is the oldest build among those behind | `Hold to update 18` |
| Console server | The deploy component without a source | `Hold to update` |
| Console page | This page's own build and install time. It has no button: `Updates itself` | none |

- **Version text:** the newest release tag at or before the build, without the `v`, then `+7` for the commits since: `0.4.2 +7`. With no release tag, the time stands alone. The time is when the commit was made.
- **State** replaces the button while it applies: `Updating 3 of 18`, `Rolled back`, `Failed`, `Up to date`. Rolled back and Failed open the side panel.
- The hold is Phase 2's: 1.5 s, release to cancel, one component at a time, stopping at the first problem. Without `deploy.available` there are no hold buttons.

**Details** opens the side panel: for each row, both versions, **What changes** (the titles of the commits in between, five, then `and 4 more`), the hold button, and **Pick projects**, which lists each dispatcher with its version and its own hold button. While one updates, its six steps show under it, as in Phase 2's deploy panel.

## Side panel

520px, over the right side of the page. It closes with Close, Escape or by opening another. Focus moves into it and returns to the control that opened it. Under 1100px it fills the window.

- **One project:** repo, account, waiting, running, queued with the split, spend today against its limit, last 24 hours, dispatcher version, last report. Buttons: Show only this project, Check now, Hold to pause or Hold to resume. The idle line goes here too.
- **Runs, last 24 hours:** result, issue, cost, age, newest first, with updates mixed in. **Open History** at the end.

## Phone

A 60px header (Project menu, feed status, Check), the content, and a tab bar with **Now**, **Spend** and **Updates**. Only the content scrolls. Every target is at least 44px, and the tab bar clears the home indicator with `env(safe-area-inset-bottom)`.

- **Now** opens first on every visit. Its badge is the waiting count. The three counts are buttons that choose the list under the bar: Waiting, Running or Queued. Waiting is chosen on load.
- **Waiting** cards open to the same facts, with a full-width button. HANDS-ON and DEPLOY say `At a computer: 2 lines as butterfly on klondike` and link to the issue; the phone has no Copy command.
- **Queued** cards each give their reason in words: `Ready: starts when a slot is free`, `Waiting for you to merge #371`, `Changes the same area as #394, running now`, `Project is paused`.
- **Spend** has the dial, work done and By project, always open.
- **Updates** has one card per row, with what changes and a full-width hold button. Its badge is the number of rows with an update ready or a failure.
- **Hold to stop** is on the opened Running card, where the feed has Stop.

## What goes away

The scope chips, the Recent column, the separate Last 24 hours panel, the queue sheet, the deploy panel under the stacks, and the sources section. What they showed is in the Project menu, the runs panel, Work done, the phone's Queued list and the reason line, Versions and updates, and the project side panel.

On desktop the Queued count opens the side panel with the same list the phone shows, titled **Queued**.
