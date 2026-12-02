# Blocked card reply link has no PR fallback

- **Date:** 2026-12-02
- **Decision:** A blocked card's "Reply in GitHub" link goes to the reply URL or the issue, never the PR, and the card says "Reply on the issue to answer".
- **Why:** Only a reply on the issue resumes the run; removing `blocked` by hand restarts it without the answer.
- **Approved by:** None
