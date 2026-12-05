### 2026-12-05 The light theme is opt-in by attribute and defaults to the system setting

- **Decision:** Light tokens apply only under `data-theme="light"`; dark stays on `:root`. The page offers System, Dark and Light, remembered per device, defaulting to System. In light, `needs` is ochre (#9a7000) and the state colours are darker so text meets 4.5:1 on every ground.
- **Why:** Applying light from `prefers-color-scheme` in CSS would switch the Phase 1 screens to light before their components are checked in it. A bright yellow can't reach 3:1 on white.
- **Rejected:** A media-query-only theme (no override, and it would change Phase 1 today).
- **Decided by:** Claude
- **Approved by:** danjamk, replied "push... I like it all" in the working session
- **Evidence:** Issue #182; `console/design/tokens.json`; `console/test/contrast.test.ts`
