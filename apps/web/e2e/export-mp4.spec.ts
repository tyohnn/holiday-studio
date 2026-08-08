import { copyFileSync, existsSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { expect, test } from "@playwright/test"

/**
 * Release condition (docs/audit/00-summary.md §G-7 / F-PS-008): "MP4와
 * unlisted link가 Chrome·Safari에서 재생된다" — this half covers the MP4.
 * The encoder itself (`packages/previz-runtime`'s `mp4-muxer`-based guide
 * video export, driven from `components/studio/export-dialog.tsx`) has
 * unit coverage already (`tests/export-state-machine.test.ts`); what only a
 * real browser can confirm is that the *bytes it produces* are a file a
 * real `<video>` element (real Chromium/WebKit decoder, not a mock) will
 * actually load and play — a muxing bug (bad box layout, wrong codec
 * parameters, a truncated moov atom) can pass every unit test on the
 * encoder's own internal state machine while still producing a file no
 * player can open.
 *
 * Skipped by default: producing a real exported .mp4 means running the
 * full pipeline (Compose → `plan_scene` agent run, needs a real
 * an AI Gateway credential → Studio → Export), which this task's environment
 * has neither the credentials nor the running Supabase stack for.
 *
 * To run locally:
 *   1. Get a real exported file: run the app end-to-end (`supabase start`,
 *      a real AI Gateway credential, `pnpm --filter @previz/web dev`),
 *      generate a scene, and use Studio's Export action
 *      (`components/studio/export-dialog.tsx`) — save the downloaded
 *      `previz.mp4` somewhere on disk.
 *   2. Run with that path:
 *      `PREVIZ_E2E_MP4_FIXTURE=/absolute/path/to/previz.mp4 pnpm --filter @previz/web e2e`
 */
const mp4FixturePath = process.env.PREVIZ_E2E_MP4_FIXTURE

test.describe("F-PS-008 · exported MP4 is loadable and playable in a <video> element", () => {
  test.skip(
    !mp4FixturePath || !existsSync(mp4FixturePath),
    "requires PREVIZ_E2E_MP4_FIXTURE — the filesystem path to a real exported .mp4 (see this file's header for how to produce one)"
  )

  test("a plain <video> element loads the file and advances playback", async ({ page }) => {
    // Video and harness page must be same-origin (both `file://`, same
    // directory) — loading a `file://` <video src> from an http(s) page
    // is blocked by the browser as cross-origin, which would make this
    // fail for a reason that has nothing to do with the MP4 itself.
    const dir = mkdtempSync(path.join(tmpdir(), "previz-mp4-e2e-"))
    const localCopy = path.join(dir, "previz.mp4")
    copyFileSync(mp4FixturePath!, localCopy)

    const harnessHtml = path.join(dir, "index.html")
    writeFileSync(
      harnessHtml,
      `<!doctype html><html><body><video id="v" src="previz.mp4" muted playsinline></video></body></html>`
    )

    await page.goto(`file://${harnessHtml}`)
    const video = page.locator("#v")

    // Loads and has real, positive duration/dimensions — a corrupt/
    // unplayable file surfaces here as `duration` staying `NaN` or the
    // element erroring out instead.
    await expect
      .poll(async () => video.evaluate((el: HTMLVideoElement) => el.readyState), { timeout: 10_000 })
      .toBeGreaterThanOrEqual(1) // HAVE_METADATA
    const duration = await video.evaluate((el: HTMLVideoElement) => el.duration)
    expect(Number.isFinite(duration)).toBe(true)
    expect(duration).toBeGreaterThan(0)

    // Actually plays, not just "has metadata" — `currentTime` must advance.
    await video.evaluate((el: HTMLVideoElement) => el.play())
    await expect
      .poll(async () => video.evaluate((el: HTMLVideoElement) => el.currentTime), { timeout: 10_000 })
      .toBeGreaterThan(0)
  })
})
