# Runs chart counts ended runs by start hour

- **Date:** 2026-12-02
- **Decision:** The runs-per-hour chart buckets runs by the UTC hour they started in, over 24 hour-aligned buckets ending in the current hour, stacked by outcome. Queued, waiting and running runs are left out. The chart sits above the runs table on the desktop layout only, using existing styles.
- **Why:** The issue asks for outcomes by hour and the source on hover; it doesn't say where in-flight runs go or which layouts get the chart. Leaving the pager out keeps the narrow screen short, and avoids a new design element.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** PR for #165
