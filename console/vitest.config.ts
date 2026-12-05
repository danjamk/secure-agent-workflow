import { defineConfig } from "vitest/config";

// The tests read local times, so pin the zone they run in (#168).
process.env.TZ = "America/Chicago";

export default defineConfig({ test: { css: true } });
