### 2026-11-30 Render a plain stacked pager until W1-6

- **Decision:** Below 760px the shell switches to `renderPager`, which for now stacks the header, the waiting cards (compact), one line per run and the spend strip. W1-6 replaces it with the pager design.
- **Why:** The issue puts the layout switch in W1-5 and the pager's rendering in W1-6. A phone shouldn't get a blank page or the 1440px layout squeezed in between.
- **Rejected:** Rendering nothing below 760px until W1-6 merges.
- **Decided by:** Claude (build agent, #133)
- **Approved by:** None
- **Evidence:** #133, console-phase-1.md W1-6
