# Pause, Resume and source panels are built from the existing components

- **Date:** 2026-12-03
- **Decision:** Pause and Resume reuse Stop's pill, ring, 1.5 s hold and tokens, with a pause or play mark in the ring. The current pause shows in an alarm-card block (`PAUSED`, reason, who, since when) above the hold. A source panel is a `oc-panel` with the source's name, host and its own feed chip, the compact spend strip, slots and queue, the status, the pause block and the hold. Sources sit at the top of the runs column on the control room and after Now on the pager. This layout is for Claude Design to ratify or replace.
- **Why:** `console/design/` has no Pause, Resume or per-source panel, and wave issues can't edit it. The operator replied on #157 to build them from the existing components and tokens.
- **Rejected:** Waiting for Claude Design. The operator chose to build now.
- **Decided by:** Claude proposed, danjamk chose
- **Approved by:** None
- **Evidence:** Issue #157 and its comments; `console/src/controls.ts`, `console/src/app.ts` (`sourcesSection`)
