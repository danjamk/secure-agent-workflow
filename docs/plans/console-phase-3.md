# Plan: Operator console, Phase 3 (one screen)

Status: Draft · Date: 2027-01-01 · Spec: [0002](../specs/0002-operator-console.md) · Follows: [console-phase-2.md](console-phase-2.md) · Tracking issue: #223 · Design: [`console/design/screens/phase-3.md`](../../console/design/screens/phase-3.md)

## Summary

The Phase 2 dashboard runs well below the fold, shows versions as commit hashes, and lays out one chip and one card per project, which doesn't scale past a few. Phase 3 rebuilds the dashboard to fit one laptop window, adds a phone layout with three tabs, and makes updates readable. The operator approved the desktop and phone designs on 2027-01-01.

What the operator sees, in order of importance: what waits on them with enough facts to act, what's running, work done as figures, spend, and versions with one update button. It has to hold up at 20 projects or more.

## Rules for every issue

- Change only `console/`, and never `console/design/`. No new dependency.
- Feed-agnostic: URLs relative to the page. Every field added here is optional, and a feed without it still renders.
- No approve or merge in the console.
- Each PR leaves a working console. Remove the part it replaces in the same PR, with its tests.
- Both themes, from the tokens. `console/test/contrast.test.ts` covers new pairs.

## Contract changes

All optional. The producer is the host's aggregator and deployer (devbox).

```ts
// GET /api/factory gains
sources[].account?: string;      // the account this source runs in; groups the Project menu
deploy.components[].runningInfo?: BuildInfo | null;
deploy.components[].readyInfo?: BuildInfo | null;
deploy.components[].changes?: string[];  // commit titles after running, up to ready, newest first, at most 20
deploy.components[].changesTotal?: number;

type BuildInfo = {
  release: string | null;        // newest release tag at or before the commit, such as "v0.4.2"
  commits: number | null;        // commits on the component's path since that tag; null without a tag
  committedAt: string;           // ISO 8601 UTC
};

// GET /api/history rows gain
sentBack?: number;               // pr-outcome/1 lines with outcome "sent_back"
timedRuns?: number;              // runs that recorded a duration
runSeconds?: number;             // their durations, summed, so averages add up across days and sources
// `repo` is already in the contract. The aggregator starts sending it.
```

An unknown queue reason kind reads as `other` and keeps its `detail` (#220).

## Wave 4: One-screen console

Milestone: `Wave 4: One-screen console`

**Runs:** one at a time (all `area:console`). Recommended cap: 1.

**Operator approvals:** the design and plan PR. The rest is tier 1.

**Done when:** on a 1280×800 window the dashboard shows everything with no page scroll, at 390px the three tabs work, and both render from live feeds with and without the new fields.

| # | Issue | Profile | Blocked by |
| --- | --- | --- | --- |
| E-1 | Add the approved design and this plan | operator | |
| E-2 | Contract and view model | standard-high | E-1 |
| E-3 | Top row and Project menu | standard-high | E-2 |
| E-4 | Waiting, Running and the side panel | standard-high | E-3 |
| E-5 | Versions and updates | standard-high | E-4 |
| E-6 | Phone and tablet layouts | standard-high | E-5 |

The order is a chain because each issue replaces part of the same page.

**On the host (devbox), in parallel:** projects and idle status in the combined feed (danjamk/devbox#93, danjamk/devbox#119), build versions and dates, and run durations in the history. Installing the finished build on the host comes last. Until the host sends the new fields, the console shows `–` or the time alone.

## Risks

| Risk | Handling |
| --- | --- |
| A half-built dashboard reaches the host | The host installs only a pinned build. Hold the pin PR until E-6 merges |
| The last control disappears with the part that held it | `phase-3.md`, What goes away, names the new home of each. Stop, Pause, Check now and updates each keep a test |
| Retry (#200) and the read budget gauge (#218) were designed for Phase 2 | They wait for this wave, then fit into the opened waiting row and the spend panel |
