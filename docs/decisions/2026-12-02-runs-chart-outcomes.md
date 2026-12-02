# Runs chart counts ended runs by start hour

- **Date:** 2026-12-02
- **Decision:** The runs-per-hour chart buckets runs by the UTC hour they started in, over 24 buckets ending in the current hour. It stacks merged, in review, blocked, failed and stopped. Queued, waiting and running runs are left out, since they have no outcome yet. The hover and focus card lists each outcome's count and the runs' sources; a feed with no source on a run uses the feed's own, else "this host". The chart sits above the runs table on the desktop layout only, built from existing panel, caption and hover-card styles.
- **Why:** The issue asks for outcomes by hour and the source on hover; it doesn't say where in-flight runs go or which layouts get the chart. Leaving the pager out keeps the narrow screen short, and avoids a new design element.
- **Approved by:** None
