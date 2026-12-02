### 2026-12-01 Open hover cards on the body, fixed to the window

- **Decision:** When a hover card opens, it moves to `document.body` with fixed window coordinates, closes on scroll, and returns to its token on close. Title cells show a focus ring.
- **Why:** The runs panel scrolls sideways, which would clip an absolute card. A fixed card inside a degraded panel is offset and clipped, because the panel's `filter` becomes its reference box.
- **Rejected:** Correcting the offset by measuring the card, which leaves it clipped. Dropping the degraded filter from the runs panel, which changes the lost-feed design.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Review of the PR for #154, `console/src/app.ts` (`wireHoverCards`)
