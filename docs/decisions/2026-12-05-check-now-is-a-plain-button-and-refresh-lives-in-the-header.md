# Check now is a plain button and Refresh lives in the header

- **Decision:** Check now is an ordinary click, not a press-and-hold, on each source panel whose `controls.check` is true. It sends one `POST api/check` with `{ source }` (`{}` on a single-source feed), shows "Checking…" and polls `api/factory` every 2 seconds until that source's `generatedAt` changes, or for 30 seconds at most. A rejected request keeps its error until the next click. `controls.check` is optional and reads as false when absent. Refresh is a small key in the header, disabled while a refresh is in flight, and a click restarts the 15 second timer. Both reuse the existing `oc-key` and chip styles, so `console/design/` is unchanged.
- **Why:** Check now changes nothing but timing, so the hold that guards Pause and Resume would add friction with no protection. The 30 second limit means a slow pass can't leave the button disabled for good.
- **Rejected:** Holding to confirm, as for Pause (nothing to protect against). Waiting forever for `generatedAt` (a quiet host would strand the button). Treating a missing `controls.check` as a bad feed (older feeds must still validate).
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #179; `console/src/check.ts`; `console/test/check.test.ts`
