### 2026-11-29 Put the console shell at console/index.html

- **Decision:** The new page is `console/index.html`, as the issue names it. `console/public/index.html`, the placeholder the Worker serves today, is left alone, and nothing yet copies the shell, `app.js` or the design's CSS into `public/`.
- **Why:** `console/index.html` is tier 1; `console/public/**` and `console/package.json` (where a build script would go) are tier 2 and always reviewed. The plan's H-1 described a build that copies `index.html` and `design/*.css` into the served directory, but #105 shipped without one. Wiring it is a follow-up for the operator, and nothing here needs it yet: there's no `app.js` until the screens are built.
- **Rejected:** Replacing `console/public/index.html` in this PR, which would make it tier 2.
- **Decided by:** Claude (build agent, #129)
- **Approved by:** None
- **Evidence:** #129, `.github/self-tier-map.yml`, `docs/plans/console-phase-1.md` (H-1)
