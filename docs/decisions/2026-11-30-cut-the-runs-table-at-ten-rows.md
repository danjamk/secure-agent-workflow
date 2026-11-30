### 2026-11-30 Cut the runs table at ten rows

- **Decision:** The control room's runs table shows the ten newest runs, then "N more today ↗" (or "N more in the last 24 h ↗" when some started before the UTC day). That link and "All runs ↗" open the operator's pull requests on GitHub, newest first (`is:pr involves:@me sort:created-desc`).
- **Why:** `phase-1.md` asks for "6 more today" past a cutoff but names no cutoff, and ten rows fit the 940px artboard with the header and banner row. The route contract has no URL for run history, so the nearest GitHub view stands in.
- **Rejected:** Showing every run from the last 24 hours, which pushes the table past one screen on a busy day; a search by an `agent` label, which doesn't exist.
- **Decided by:** Claude (build agent, #133)
- **Approved by:** None
- **Evidence:** #133, `console/design/screens/phase-1.md` (Runs), `console/src/app.ts` (`RUN_ROWS`, `RUNS_URL`)
