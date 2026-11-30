### 2026-11-30 Draw no projection without a burn rate

- **Decision:** When `hourly` is null, the Runway face draws the bands and spend now, with no cone and no projection, and the Dial shows no forecast pointer or chip. When the series has a burn rate but less than two hours of spread, the projection is drawn without the cone.
- **Why:** The issue says to draw the projection without the cone when `hourly` is null, but W1-2's view model takes the burn rate from the last full hour of `hourly`, so with no series there is no burn rate and no forecast (plan Gaps 3 says the same). A projection from another rate would disagree with the dial, the runway line and the pager on the same screen.
- **Rejected:** Projecting from the day's average rate when `hourly` is null, which would show a forecast nowhere else on the screen.
- **Decided by:** Claude (build agent, #132)
- **Approved by:** None
- **Evidence:** #132, `console/src/view.ts` (`burnRate`), console-phase-1.md Gaps 3, `console/test/gauge.test.ts`
