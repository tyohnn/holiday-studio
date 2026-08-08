import { expect, test } from "@playwright/test"

/**
 * Release condition (docs/audit/00-summary.md §G-7 / F-PS-009): "unlisted
 * link이 Chrome·Safari에서 재생된다" — a visitor with no session/login can
 * open a share link and watch the previz play.
 *
 * Skipped by default: `/s/[token]` (`app/s/[token]/page.tsx`, owned by
 * another agent in this milestone — out of this task's edit scope)
 * resolves the token against a real Supabase row via `@previz/storage`'s
 * `resolveShare`. D-06 keeps all storage access server-side, so there is
 * no client-side fixture/mock path a Playwright test could substitute —
 * this genuinely needs a live token backed by a running stack.
 *
 * To run locally:
 *   1. `supabase start` (repo root) — the local Supabase/Postgres stack.
 *   2. `pnpm --filter @previz/web dev` (or `next start` against a build),
 *      then create a project + version and a share link through the app
 *      itself (Compose → wait for generation → Studio's Share action),
 *      OR seed one directly via `@previz/storage`'s `createShare`.
 *   3. Run with the resulting URL:
 *      `PREVIZ_E2E_SHARE_URL=http://localhost:3100/s/<token> pnpm --filter @previz/web e2e`
 */
const shareUrl = process.env.PREVIZ_E2E_SHARE_URL

test.describe("F-PS-009 · unlisted share link plays for a visitor", () => {
  test.skip(
    !shareUrl,
    "requires PREVIZ_E2E_SHARE_URL — a live share token seeded against a running Supabase stack (see this file's header)"
  )

  test("a visitor can open the link with no session and watch the previz play", async ({ page }) => {
    await page.goto(shareUrl!)

    // Read-only playback surface (`SharePlayer` → `PreviewCanvasPanel`,
    // reused from Studio).
    await expect(page.getByRole("region", { name: "Previz 재생" })).toBeVisible()

    // `exact: true` because Playwright's accessible-name matching is
    // substring-based by default, and `ShotTimeline` renders two buttons
    // whose names overlap: "재생" (play) and "처음부터 다시 재생" (restart).
    // Without it this resolved to both and failed on strict mode — a locator
    // bug, not a product one: the two names are perfectly distinguishable to
    // a screen reader, and narrowing the locator changes nothing about what
    // this test asserts.
    const playButton = page.getByRole("button", { name: "재생", exact: true })
    await expect(playButton).toBeVisible()
    await playButton.click()

    // Real playback, not just a static frame: the timeline's time readout
    // (`ShotTimeline`'s `formatTimecode(t)`, e.g. "0:01.2") must actually
    // advance once Play is pressed.
    const timeReadout = page.getByText(/^\d:\d\d\.\d/).first()
    const before = await timeReadout.textContent()
    await expect
      .poll(async () => timeReadout.textContent(), { timeout: 5_000 })
      .not.toBe(before)
  })
})
