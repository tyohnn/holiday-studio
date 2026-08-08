import { defineConfig, devices } from "@playwright/test"

/**
 * Playwright scaffold for the release conditions Vitest structurally can't
 * verify (docs/audit/00-summary.md §G-7): "MP4와 unlisted link가 Chrome·
 * Safari에서 재생된다" needs a real MP4 decoder and a real WebGL/canvas
 * pipeline in a real browser engine — jsdom has neither, and Vitest's unit
 * tests (`vitest.config.ts`) never will.
 *
 * This is a separate, standalone test runner from Vitest on purpose:
 * - `apps/web/package.json`'s `test` script (`vitest run`, wired into the
 *   root `pnpm turbo test` pipeline) does not run anything here — Vitest is
 *   only ever pointed at `tests/**\/*.test.{ts,tsx}` (see `vitest.config.ts`),
 *   and this config's `testDir` (`./e2e`) never overlaps that glob.
 * - Nothing in `turbo.json`'s `test` task references Playwright or an `e2e`
 *   task, so `pnpm turbo build lint typecheck test` never touches this
 *   file — intentional: these specs need a running app on a real URL, a
 *   seeded Supabase stack, and (for the generate-to-export path) a real
 *   an AI Gateway credential, none of which belong in the fast/deterministic
 *   default pipeline (AGENTS.md: "테스트는 결정론적이어야 한다").
 *
 * Run them explicitly via `pnpm --filter @previz/web e2e` (see the `e2e`
 * script in `package.json`) once the per-spec prerequisites documented in
 * each `e2e/*.spec.ts` file are met — both specs `test.skip()` themselves
 * with a clear reason otherwise, so `playwright test` always reports them
 * as (skipped) rather than simply not existing.
 */
const PORT = process.env.PLAYWRIGHT_PORT ?? "3100"
const BASE_URL = process.env.PLAYWRIGHT_BASE_URL ?? `http://localhost:${PORT}`

export default defineConfig({
  testDir: "./e2e",
  timeout: 30_000,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
  },
  // Chromium + WebKit only, matching the release condition's exact
  // wording ("Chrome·Safari에서 재생된다") — no Firefox project, since
  // nothing in the spec requires it.
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
  // Deliberately no `webServer` block: these specs target a specific
  // seeded URL/fixture via env vars (`PREVIZ_E2E_SHARE_URL`,
  // `PREVIZ_E2E_MP4_FIXTURE`), not a freshly-booted, unseeded `next dev` —
  // see each spec file for exactly what has to exist first.
})
