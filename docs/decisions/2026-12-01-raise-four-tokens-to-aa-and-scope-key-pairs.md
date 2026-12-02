### 2026-12-01 Raise four tokens to AA and scope key pairs

- **Decision:** Changed `text-3` to `#788db2`, `stopped` to `#596ea0`, `stop-top` to `#d82144` and `signal-top` to `#1f68f4` in `design/tokens.json` and `tokens.css`, and updated the usage text that quoted the old ratios (`text-3`, `stopped`, `well`, `text-bright`, `on-stop`). The contrast test now checks keys only for `text-1` and `text-2`, the two colours `components.css` sets on a key, and has no known-failures list.
- **Why:** The operator allowed these token changes on #151 and gave the values. No token change can bring `text-3`, `stopped` or the state colours to AA on the key grounds, and no component puts them there, so the test doesn't check pairs that never occur.
- **Rejected:** Raising `text-3` to `#899bbc` for keys, which sits 1.35:1 from `text-2` and flattens the text hierarchy. Editing `design/README.md`, which still says `text-3` misses 4.5:1 on panels (left alone: the issue allows only the tokens).
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #151, where the operator (danjamk) gave the four values and said to use `text-2` for text on keys; `console/test/contrast.test.ts`
