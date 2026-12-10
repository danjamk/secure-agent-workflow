### 2026-12-06 The broker drops non-broker entries when it loads the manifest

- **Decision:** `load_manifest` validates every entry, then returns only those whose `store` includes `broker`, and prints one INFO line naming the rest. `setup`, `set`, `status` and `check` see broker entries only.
- **Why:** One filter covers all four commands, and none of them can store or check an entry by mistake. The INFO line keeps the skipped entries visible in the daily job's log.
- **Rejected:** Filtering in each command, which is four places to keep in step.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** #181 (accept operator fields in the credential manifest), `deploy/credentials/test_credentials.py`
