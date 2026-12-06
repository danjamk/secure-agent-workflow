### 2026-12-06 Answer cards reply on the comment, not the PR

- **Decision:** An ANSWER card shows the question (two lines, the rest behind "more"). Its primary button is Reply, opening `replyUrl`, else the issue. The PR is a secondary "Open PR" link. A question is split on newlines, so "two lines" means two lines of the note. Each line is its own row, because the card's text line is one clipped line; the "more" toggle sits in the row below, outside it.
- **Why:** The agent asks on the issue's handoff note. The PR shows nothing to answer and looks ready to merge, so the old button sent the operator to the wrong place.
- **Rejected:** Falling back to the PR when there is no `replyUrl`; clamping by characters instead of lines.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #205
