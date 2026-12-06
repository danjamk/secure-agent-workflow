### 2026-12-06 Update all asks for one row at a time and stops at the first problem

- **Decision:** A completed hold on Update all sends one `POST api/deploy {component}` for the first ready row in table order, waits until the feed shows that row settled (`current`), then asks for the next. A rolled-back or failed row, a rejected request, or a request the feed never shows ends it: the rows not yet asked for stay ready, and the panel says where it stopped. Nothing else starts while it runs.
- **Why:** The design says Update all deploys one at a time, in table order, but not what happens after a bad outcome. Pressing on after a rollback would deploy more builds onto a host that has just shown it can't take one, and the operator can hold again once they have looked.
- **Rejected:** Carrying on past a rollback, and one request for every row at once.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #189; `console/design/components/DeployPanel.md` (Rules); `console/src/deploy.ts`; `console/test/deploy.test.ts` (Update all)
