### 2026-12-05 History scope needs a repo on the row

- **Decision:** A scope chip filters history rows by their `repo`. A feed whose rows have no `repo` can't be scoped: every chip shows the whole feed, with a note saying so. A row with no `repo` in a feed that does split by repo is left out of a scoped view. When several rows share a day, the day's median is the median of their medians.
- **Why:** Chips are projects, which are lists of repos, and history rows are per source. Showing the same figures under a different chip with no word would mislead; dropping the chips would break "the same chips". The rows carry no counts to weigh medians by.
- **Rejected:** Mapping a chip to a source, which a project doesn't follow. A weighted median, which needs counts the feed doesn't send.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #188, PR #192, `console/src/history-model.ts`
