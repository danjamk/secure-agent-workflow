### 2026-12-05 Filled blocked and failed tokens use the lamp fills in the light theme

- **Decision:** In light, `oc-token--blocked` and `oc-token--failed` fill with `caution-bottom` and `warning-bottom` instead of the state colours, and the contrast test checks those two pairs in dark only.
- **Why:** The light state colours are dark enough for text, so dark text on them fails 4.5:1. The lamp fills keep the solid tokens bright and readable.
- **Rejected:** Light text on the dark state colours (it would invert the token style between themes).
- **Decided by:** Claude
- **Approved by:** danjamk, replied "push... I like it all" in the working session
- **Evidence:** Issue #182; `console/design/components.css`; `console/test/contrast.test.ts`
