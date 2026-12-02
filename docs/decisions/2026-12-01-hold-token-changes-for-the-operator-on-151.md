### 2026-12-01 Hold token changes for the operator on #151

- **Decision:** Fixed the link colour in `console/src` (an underline, weight 500 and `text-1`), added a contrast test, and listed the token pairs below AA in the test as known failures. Left `design/tokens.json` and `tokens.css` unchanged and blocked the issue on the operator's go-ahead to change them.
- **Why:** The issue allows token changes only if the operator says so in a comment, and there is no such comment. The design README also keeps tokens with Claude Design. The "PR ↗" links had no style at all, so they showed the browser's default blue; that needs no token change.
- **Rejected:** Raising the tokens anyway. Weakening the test's threshold. Reading "both themes" as two themes: tokens.json defines one, dark.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #151, `console/test/contrast.test.ts`

Superseded by `2026-12-01-raise-four-tokens-to-aa-and-scope-key-pairs.md`: the operator then allowed the token changes on #151.
