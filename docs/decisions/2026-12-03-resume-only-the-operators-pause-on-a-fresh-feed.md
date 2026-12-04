# Resume only clears the operator's own pause, and only on a fresh feed

- **Decision:** The page offers Resume only while the source's pause reason is `operator`, and Pause only while it has none. A pause for spend or a usage limit shows its reason and no hold. Resume is disabled, with "Resume waits for a fresh feed", while that source is stale or the page's own feed is lost. Pause is never blocked that way. Before a hold completes it is checked again against the latest data, and nothing is sent if the pause changed or the control is no longer offered.
- **Why:** Resume clears a pause someone set for a reason (ADR-013), and the console may be showing an out-of-date one. Pause is idempotent, so a stale view can't make it do harm, and an operator may want it most when a host has gone quiet. Spend and usage pauses end by themselves, and the controls are for the operator's own pause.
- **Rejected:** Allowing Resume on any pause, and blocking both holds on a stale source. The first lets the operator lift a spend pause the host will reapply. The second stops the operator pausing a host that stopped reporting.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** ADR-013; `queueAction` in `console/src/view.ts`; `console/test/sources.test.ts` and `console/test/controls.test.ts`
