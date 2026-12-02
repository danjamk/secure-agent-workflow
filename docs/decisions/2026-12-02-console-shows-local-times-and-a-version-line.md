### 2026-12-02 The console shows local times and a version line

- **Decision:** Every clock time shows in the browser's zone with a short label (`8:21 AM CST`), truncated to the minute, with the UTC time on hover and focus where the time has its own element. The footer reads `version.json` next to the page (`version`, `installedAt`); without it, it shows the Worker's `health` build id and no install time. The runway chart's hour ticks show local hours too. The suite pins a fixed `TZ` in `console/vitest.config.ts`.
- **Why:** The operator works outside UTC and couldn't tell whether the console had updated. The issue's example (`14:21:48Z` is `8:21 AM`) needs truncation, not rounding, so forecast times now read a minute earlier at times. The build version comes from `/health` because adding a build step means editing `console/package.json`, a tier 2 path the issue did not cover.
- **Rejected:** A generated build file written by the build script (tier 3 change). Keeping rounding (contradicts the issue's example).
- **Decided by:** Claude
- **Approved by:** None
- **Evidence:** Issue #168, PR #176
