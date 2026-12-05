### 2026-12-05 Action labels are tinted chips with their own grounds

- **Decision:** Each action label is its colour as text on a matching `act-*-bg` ground with a light outline, not a solid fill. ANSWER is a lighter blue than `running`, and PLAN is orange rather than amber.
- **Why:** Six solid fills on one column is loud for a calm dashboard. A paired ground lets each label meet 4.5:1 in both themes, and the hue shifts keep ANSWER from reading as a run and PLAN from reading as needs yellow.
- **Rejected:** Solid filled labels with dark text.
- **Decided by:** Claude
- **Approved by:** danjamk, replied "push... I like it all" in the working session
- **Evidence:** Issue #182; `console/design/components/ActionLabel.md`; `console/test/contrast.test.ts`
