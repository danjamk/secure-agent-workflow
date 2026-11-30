### 2026-11-30 Give the pager a plain notice instead of the banner row

- **Decision:** On the pager, a lost feed or a spend pause shows one amber-edged well under the header with plain lines ("Showing the last update from 09:43. Stop still works.", "▲ Queue paused for spend. …"), not the desktop banner row with its caution lamps. The header's feed chip keeps the "FEED LOST 00:14" clock on the pager too.
- **Why:** `pager-states.dc.html` shows exactly that notice and the clock in the chip, and lamps beside a message don't fit 390px without wrapping awkwardly. The pager artboards don't show the spend pause, so it reuses the same notice.
- **Rejected:** Reusing `bannerRow()` at pager margins, which squeezes the desktop layout (spec 0002, Avoid).
- **Decided by:** Claude (build agent, #134)
- **Approved by:** None
- **Evidence:** #134, `console/design/reference/pager-states.dc.html`
