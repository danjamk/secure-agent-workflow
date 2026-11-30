### 2026-11-30 Add UTC to the forecast chip

- **Decision:** The chip reads "◇ $103 by 24:00 UTC", widened to fit, and the pager's burn line uses the same words. The runway line keeps the reference's "pauses 19:37 · 5h 17m".
- **Why:** The issue's acceptance asks for "by 24:00 UTC", and the spend day is the UTC day (ADR-005), so a bare "24:00" could read as local midnight. The runway line's wording is fixed by the acceptance too.
- **Decided by:** Claude (build agent, #132)
- **Approved by:** None
- **Evidence:** #132 Acceptance, `console/design/reference/desktop.dc.html`
