### 2026-12-05 The phone always opens on the Waiting tab

- **Decision:** Under 700px the Waiting tab is selected on every load; the selected tab is not remembered.
- **Why:** The phone is opened to respond. Remembering Running would hide new waiting items on the next visit.
- **Rejected:** Remembering the last tab per device.
- **Decided by:** Claude
- **Approved by:** danjamk, replied "push... I like it all" in the working session
- **Evidence:** Issue #182; `console/design/screens/phase-2.md`
