### 2026-12-05 The history page asks the feed for one day more than it shows

- **Decision:** The page requests `days` equal to the days shown (the range, and at least 14) plus one. The tiles still cover only the days shown, ending at the range's last day.
- **Why:** The feed counts `days` back from the host's today, and the range can end at yesterday when the host is behind this machine's zone or has no runs yet today. Asking for exactly the days shown then never fetched the oldest day, so its merges, runs and cost were missing while the per-day averages still divided by the full range.
- **Rejected:** Deriving the fetch from the computed end, which needs a second round trip or a feed parameter that doesn't exist; and dividing the averages by the days fetched, which hides the gap instead of closing it.
- **Decided by:** Claude, on a review finding
- **Approved by:** None
- **Evidence:** PR review of #188, `console/src/history-model.ts` (`daysToFetch`, `daysShown`)
