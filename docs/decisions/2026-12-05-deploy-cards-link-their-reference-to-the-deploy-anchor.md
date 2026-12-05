### 2026-12-05 Deploy cards link their reference to the #deploy anchor

- **Decision:** A DEPLOY card's reference links to `#deploy`, a fragment on the same page. C-7 gives the Deploy panel that id. The card builder takes a `deployHref` option, and null leaves the reference as text.
- **Why:** The design has the reference scroll to the panel's row, but the panel isn't built yet and the feed names no component on the item. A fragment is relative to the page, so it works under every feed's path, and it does nothing harmful until the panel exists.
- **Rejected:** Linking the reference to the issue, as for the other cards, which gives the operator no way to the panel.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #185; `console/design/components/StackCard.md`; `console/src/waiting.ts`
