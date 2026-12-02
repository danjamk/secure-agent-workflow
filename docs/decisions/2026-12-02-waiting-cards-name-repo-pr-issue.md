### 2026-12-02 Waiting cards name the repo, the PR and the issue

- **Decision:** Every blocked, approval and failed card opens with `repo · PR #N`, or `repo · issue #N, no PR yet` when there's no PR. The title keeps `#issue title` with the number linking to the issue. A blocked card's meta line shows the linked issue number without the repo, which the first line now carries.
- **Why:** The number in the title is the issue's, which operators read as the PR's.
- **Rejected:** Putting the line in the head row, which is already full of tag, kind and age.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #163
