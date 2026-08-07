import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * `app/studio/[projectId]/analytics-actions.ts` — the Server Actions the
 * browser-originated F-PS-011 events (`preview_played`,
 * `export_started`/`export_succeeded`/`export_failed`) go through, since
 * the analytics sink is server-only. `export-dialog.test.tsx`/
 * `studio-shell.test.tsx` already cover that the client *calls* these with
 * the right arguments (mocking this module wholesale); this file covers
 * what these functions do with those arguments — the `versionId === null`
 * skip and the `findVersionSeq` lookup.
 */

const requireSessionIdMock = vi.fn()
vi.mock("@/lib/session", () => ({
  requireSessionId: () => requireSessionIdMock(),
}))

const trackEventMock = vi.fn()
vi.mock("@/lib/analytics/track", () => ({
  trackEvent: (...args: unknown[]) => trackEventMock(...args),
}))

const listVersionsMock = vi.fn()
vi.mock("@previz/storage", () => ({
  createProjectStoreFromEnv: () => ({ listVersions: listVersionsMock }),
}))

const OWNER = "owner-session"
const PROJECT_ID = "project-1"

describe("F-PS-011 · analytics-actions.ts", () => {
  beforeEach(() => {
    requireSessionIdMock.mockReset().mockResolvedValue(OWNER)
    trackEventMock.mockReset().mockResolvedValue(undefined)
    listVersionsMock.mockReset().mockResolvedValue({ ok: true, value: [{ id: "version-1", seq: 5 }] })
  })

  it("F-PS-011 · trackPreviewPlayedAction fires preview_played with the given action/shot_index", async () => {
    const { trackPreviewPlayedAction } = await import(
      "@/app/studio/[projectId]/analytics-actions"
    )
    await trackPreviewPlayedAction(PROJECT_ID, "scrub", 2)

    expect(trackEventMock).toHaveBeenCalledWith({
      name: "preview_played",
      ps_sid: OWNER,
      project_id: PROJECT_ID,
      properties: { action: "scrub", shot_index: 2 },
    })
  })

  it("F-PS-011 · trackExportStartedAction resolves version_seq via listVersions and fires export_started", async () => {
    const { trackExportStartedAction } = await import(
      "@/app/studio/[projectId]/analytics-actions"
    )
    await trackExportStartedAction(PROJECT_ID, "version-1")

    expect(trackEventMock).toHaveBeenCalledWith({
      name: "export_started",
      ps_sid: OWNER,
      project_id: PROJECT_ID,
      properties: { version_seq: 5 },
    })
  })

  it("F-PS-011 · trackExportStartedAction skips entirely when versionId is null (fixture scenes)", async () => {
    const { trackExportStartedAction } = await import(
      "@/app/studio/[projectId]/analytics-actions"
    )
    await trackExportStartedAction(PROJECT_ID, null)

    expect(trackEventMock).not.toHaveBeenCalled()
    expect(listVersionsMock).not.toHaveBeenCalled()
  })

  it("F-PS-011 · trackExportStartedAction skips when the version can't be resolved (listVersions failure)", async () => {
    listVersionsMock.mockResolvedValue({ ok: false, error: { kind: "not_found", message: "x" } })
    const { trackExportStartedAction } = await import(
      "@/app/studio/[projectId]/analytics-actions"
    )
    await trackExportStartedAction(PROJECT_ID, "version-1")

    expect(trackEventMock).not.toHaveBeenCalled()
  })

  it("F-PS-011 · trackExportSucceededAction fires export_succeeded with the resolved version_seq and given metrics", async () => {
    const { trackExportSucceededAction } = await import(
      "@/app/studio/[projectId]/analytics-actions"
    )
    await trackExportSucceededAction(PROJECT_ID, "version-1", 1234, 999999, 8)

    expect(trackEventMock).toHaveBeenCalledWith({
      name: "export_succeeded",
      ps_sid: OWNER,
      project_id: PROJECT_ID,
      properties: { version_seq: 5, elapsed_ms: 1234, file_size_bytes: 999999, duration_s: 8 },
    })
  })

  it("F-PS-011 · trackExportFailedAction fires export_failed with the resolved version_seq and reason_code", async () => {
    const { trackExportFailedAction } = await import(
      "@/app/studio/[projectId]/analytics-actions"
    )
    await trackExportFailedAction(PROJECT_ID, "version-1", 500, "render_failed")

    expect(trackEventMock).toHaveBeenCalledWith({
      name: "export_failed",
      ps_sid: OWNER,
      project_id: PROJECT_ID,
      properties: { version_seq: 5, elapsed_ms: 500, reason_code: "render_failed" },
    })
  })

  it("F-PS-011 · a failing analytics call from any of these actions never throws", async () => {
    trackEventMock.mockReset().mockRejectedValue(new Error("sink is down"))
    const { trackExportStartedAction, trackPreviewPlayedAction } = await import(
      "@/app/studio/[projectId]/analytics-actions"
    )

    await expect(trackExportStartedAction(PROJECT_ID, "version-1")).resolves.toBeUndefined()
    await expect(trackPreviewPlayedAction(PROJECT_ID, "play", 0)).resolves.toBeUndefined()
  })
})
