### 2026-12-05 Yellow means only waiting on the operator in Phase 2

- **Decision:** In Phase 2 screens the `needs` yellow marks only what waits on the operator: the waiting card edge, the Waiting segment of the work bar and repo bars, and the waiting count on chips and the phone tab. The spend dial's near-limit zone is red, History charts are neutral, and PLAN is orange.
- **Why:** The brief reserves yellow for "needs me". Phase 1's dial used amber for its caution zone, which would make the cockpit yellow when nothing waits.
- **Rejected:** Keeping the amber caution zone on the dial (yellow would then mean two things on one screen).
- **Decided by:** Claude
- **Approved by:** danjamk, replied "push... I like it all" in the working session
- **Evidence:** Issue #182; `console/design/screens/phase-2.md`; `console/design/components/EnvelopeDial.md`
