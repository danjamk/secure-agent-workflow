### 2026-12-06 The validator checks kind and store and leaves the other operator fields free

- **Decision:** The new fields are optional. The validator checks `kind` and `store` against their lists. It doesn't require `vault` for a `1password` entry or check `vault`, `item`, `description`, `rotate` or `issue`.
- **Why:** `store` decides what the broker does, so it must be right here. The other fields matter only to the operator-side tool, which enforces its own rules, and repeating them here would mean two copies to keep in step.
- **Rejected:** Requiring the operator fields on every entry, which would break every existing manifest.
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** #181 (accept operator fields in the credential manifest)
