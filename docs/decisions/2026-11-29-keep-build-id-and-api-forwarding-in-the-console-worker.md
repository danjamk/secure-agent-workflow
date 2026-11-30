### 2026-11-29 Keep BUILD_ID and the API forwarding in the console Worker

- **Decision:** The console Worker keeps serving `/health` from `BUILD_ID` and forwarding `/api/*` to the orchestrator, and now answers 404 to anything else, instead of handing it to the static files.
- **Why:** W1-1 says `VERSION` and "anything else 404", but it predates #105, which built the Worker with `BUILD_ID` set by `deploy.sh` and the `/api/*` forwarding the console needs. Renaming the variable means changing `wrangler.jsonc` and `deploy.sh`, which are tier 2 and 3. Static files are served before the Worker runs, so only a request with no file behind it reaches the 404.
- **Rejected:** Renaming `BUILD_ID` to `VERSION`; dropping the forwarding to match the plan's "anything else 404" word for word.
- **Decided by:** Claude (build agent, #129)
- **Approved by:** None
- **Evidence:** #129, #105, `console/src/worker.ts`, `console/wrangler.jsonc`
