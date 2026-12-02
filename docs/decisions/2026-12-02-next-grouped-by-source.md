# Next groups by source on a combined feed

- **Date:** 2026-12-02
- **Decision:** On a combined feed, Next gets one header row per source (`factory · 4`, the source's full count), in the order sources first appear in the queue, with at most five rows each and a link "n more" to the queue in GitHub when a source has more. A queued entry whose source is unknown, on a combined feed, goes under "other". A single-source feed keeps one flat list with no header and the old cap of eight. The source chip is gone from Now, Next and Runs rows, since the repo in the identifier already says it. The count beside "Next" stays the whole queue.
- **Why:** The chip repeated what the repo says, and a long queue from one source hid the others (#169). Grouping puts each source's work together.
- **Approved by:** None
