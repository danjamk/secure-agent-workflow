### 2026-12-06 Show the Deploy panel when the feed has `deploy`, and the keys only when it is available

- **Decision:** The Deploy panel appears whenever `factory.deploy` has components. With `deploy.available` false it shows versions and states, no hold keys and the line "deploy from the host: dx deploy". Only `available` true gives the Deploy and Update all keys.
- **Why:** Issue #189 says both "shown when `factory.deploy.available`" and "buttons hide when `available` is false". The design (`DeployPanel.md`, `phase-2.md` section 5) settles it: a deployer the operator can't use still tells them what is ready.
- **Rejected:** Hiding the whole panel when `available` is false, which would leave the DEPLOY card's `#deploy` link with no target and the operator with no view of what is waiting to be installed.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #189; `console/design/components/DeployPanel.md`; `console/design/screens/phase-2.md` section 5; `console/src/deploy-panel.ts`
