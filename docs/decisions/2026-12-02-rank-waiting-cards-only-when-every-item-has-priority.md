### 2026-12-02 Rank waiting cards only when every item has a priority

- **Decision:** The console sorts waiting cards by `priority` and numbers them only when every item carries one. If any item lacks it, the whole list keeps the kind-then-age order with no numbers. The `action.verb` is the label of the card's primary button, which keeps its existing link target.
- **Why:** The issue didn't say what a partly ranked feed should do. A mixed list can't be numbered honestly, and an older feed must render as it does today. The issue didn't say where the verb's button links, so it links where the old primary button did.
- **Rejected:** Putting unranked items last in a numbered list.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #167
