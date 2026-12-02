### 2026-12-01 Label every issue reference with its repo

- **Decision:** `issueToken` takes the run's or item's `repo` and renders the repo name without its owner in its own `oc-repo` span before the number, inside the same link. Waiting cards, the hover card title and By run today use the same "repo #N" text. The repo row in the waiting card's meta line is dropped, since the label now says it.
- **Why:** Issue numbers from different repos look the same on a combined feed. Single-source feeds show the label too, as the issue asks.
- **Rejected:** Showing the label only on combined feeds, which the issue rules out. A separate link for the repo: the issue asks that the label link to the issue, as the number does.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #153, `console/src/components.ts` (`issueToken`, `issueRef`)
