### 2026-12-02 Stop's hold sends nothing unless it completes, and a stop never silently disappears

- **Decision:** Stop sends one POST only when the 1.5 s hold completes. Releasing, the pointer leaving the button, focus leaving it during a key hold, the window losing focus or the page hiding cancels the hold. A page render that falls due mid-hold waits until the hold ends. A 202 whose body can't be read counts as accepted (the console waits for the run to read stopped), while any other failure shows an error and leaves the run running.
- **Why:** Stop is the console's only action, so an accidental send is the worse failure; a lost or unreadable answer to a stop the server accepted must not make the operator think the run is still safe to leave.
- **Rejected:** Capturing the pointer, so a drift off the button keeps the hold alive: a finger that slides away is more likely a slip than intent.
- **Decided by:** Claude, building #156
- **Approved by:** None
- **Evidence:** Issue #156, `console/src/stop.ts`, `console/test/stop.test.ts`
