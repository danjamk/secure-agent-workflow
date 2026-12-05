### 2026-12-05 Deploy holds reuse Stop's mechanics but not its colours

- **Decision:** Hold to deploy and Hold to update all fill a ring over 1.5 s on a primary key, like Stop, and never use Stop's red. Update all deploys ready rows one at a time.
- **Why:** A deploy restarts a dispatcher, so it deserves the same deliberate hold. Stop's colours stay reserved for Stop. One at a time means a bad build rolls back before the next starts.
- **Rejected:** A plain click with a confirm dialog (a menu-like step the system avoids).
- **Decided by:** Claude
- **Approved by:** danjamk, replied "push... I like it all" in the working session
- **Evidence:** Issue #182; `console/design/components/DeployPanel.md`
