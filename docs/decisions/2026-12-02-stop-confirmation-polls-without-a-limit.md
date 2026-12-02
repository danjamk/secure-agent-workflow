### 2026-12-02 A stop polls until the run leaves running, with no time limit

- **Decision:** After the stop route answers 202, the console reads `api/runs` every 2 seconds until the run reads anything but `running`, however long that takes, and the button stays on "Stopping…" meanwhile.
- **Why:** While the feed is lost the console must keep saying "confirms when the feed returns", so a time limit would drop that promise exactly when it matters. The poll is one small read every 2 seconds and ends with the page.
- **Rejected:** Giving up after a minute or two and returning the button to idle with an error, so the operator can try again. A second stop on a run the server already accepted is what ADR-010's "one POST" avoids. Left for the operator to ask for if a stuck "Stopping…" shows up in practice.
- **Decided by:** Claude, building #156
- **Approved by:** None
- **Evidence:** Issue #156, `console/src/stop.ts`, `console/test/stop.test.ts`
