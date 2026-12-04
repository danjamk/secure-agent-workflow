# Pause and Resume send a fixed reason and stop waiting after two minutes

- **Decision:** Each request sends the reason "Paused from the console" or "Resumed from the console"; the feed's front door adds who. There's no text field. After a request is accepted, the console reads `api/factory` every 2 seconds for up to 60 reads and shows "Pausing…" or "Resuming…" until the source's `pause` changes. If it never does, it shows that the request was accepted but the feed hasn't shown the change, and sends nothing again. A single-source feed that names its source sends it too; the feed ignores it.
- **Why:** The route needs a `reason` string, and a hold has no room for typing. A fixed one keeps the control to a single press-and-hold. A poll with no end would show "Pausing…" forever when a host drops a request.
- **Rejected:** An optional note field before the hold, because it adds a second step and a second input to a control that must fail safe. It can follow if the operator wants it.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** ADR-013; `REASONS` and `MAX_POLLS` in `console/src/controls.ts`
