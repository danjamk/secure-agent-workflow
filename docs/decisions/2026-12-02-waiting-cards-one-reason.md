# Waiting cards show one plain reason

- **Date:** 2026-12-02
- **Decision:** An approval card's meta line is the cleaned tier reason only, cut at the first colon. Checks count and file list are dropped from the card; files stay behind the "Files ↗" link. A blocked card's question keeps its colons and is cleaned of Markdown pairs (`code`, bold, links) and leading punctuation only. Lone `*`, `_`, `~` and leading dots are kept, so globs, identifiers and paths like `gate/**` survive; bold must sit on word boundaries.
- **Why:** Cards were noisy: stray ": ", backticked and plain file lists side by side. Colons are cut only in tier reasons, where they introduce a file list; in a question they are real text.
- **Approved by:** None
