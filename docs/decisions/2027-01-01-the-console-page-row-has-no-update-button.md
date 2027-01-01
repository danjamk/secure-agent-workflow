### 2027-01-01 The console page row has no update button

- **Decision:** The console page's row in Versions and updates shows its version and install time, and says it updates itself.
- **Why:** The page is a pinned build that the host installs on its own after the pin merges. It can't tell whether a newer build exists.
- **Rejected:** Showing it as up to date, which the page can't know.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** #223; `console/design/screens/phase-3.md`; `docs/plans/console-phase-3.md`
