# Run and waiting section labels in sentence case

- **Date:** 2026-12-02
- **Decision:** The Runs section label ("Last 24 hours, newest first", "Last known · 8:20 AM CST", on the pager "Last 24 hours · 2 running"), the runs table's column headers ("State", "Issue", "API cost", "Links") and the Waiting on you order label ("In priority order") are sentence case in the text face, set with inline styles over `oc-cap`. Other engraved capitals (the header scope, the spend panel's captions) are unchanged. The runs table's columns are now state, the run (title over meta), cost, links and Stop, so its separate Issue, Title, Elapsed and Profile columns are gone and `runsLayout` with them.
- **Why:** Spaced capitals add a type style per label (#169). The issue named section labels, so the labels beside the queue and run rows changed; the rest wait for a call on the engraved-label style.
- **Approved by:** None
