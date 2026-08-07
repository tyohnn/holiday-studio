import { beforeEach, describe, expect, it, vi } from "vitest"
import { createVersion, type Version } from "@previz/scene-graph"
import { alleyEncounter } from "@previz/scene-graph/fixtures"

/**
 * `app/studio/[projectId]/actions.ts`'s `createShareAction`/
 * `revokeShareAction` — specifically the F-PS-011 `share_created`/
 * `share_revoked` emission this task adds. `share-dialog.test.tsx` already
 * covers what the dialog does with these actions' results; this file is
 * about what the actions themselves report to analytics.
 */

const requireSessionIdMock = vi.fn()
vi.mock("@/lib/session", () => ({
  requireSessionId: () => requireSessionIdMock(),
}))

const trackEventMock = vi.fn()
vi.mock("@/lib/analytics/track", () => ({
  trackEvent: (...args: unknown[]) => trackEventMock(...args),
}))

type FakeStorageResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: { kind: string; message: string } }

function makeFakeStore() {
  const historyByProject = new Map<string, Version[]>()
  const ownerByProject = new Map<string, string>()
  const shares = new Map<string, { projectId: string; versionId: string }>()

  return {
    seed(projectId: string, ownerSessionId: string, history: Version[]) {
      ownerByProject.set(projectId, ownerSessionId)
      historyByProject.set(projectId, history)
    },
    async listVersions(
      projectId: string,
      ownerSessionId: string
    ): Promise<FakeStorageResult<Version[]>> {
      if (ownerByProject.get(projectId) !== ownerSessionId) {
        return { ok: false, error: { kind: "not_found", message: "no project" } }
      }
      return { ok: true, value: historyByProject.get(projectId) ?? [] }
    },
    async createShare(
      projectId: string,
      ownerSessionId: string,
      versionId: string
    ): Promise<FakeStorageResult<{ token: string; projectId: string; versionId: string; createdAt: string; revokedAt: string | null }>> {
      if (ownerByProject.get(projectId) !== ownerSessionId) {
        return { ok: false, error: { kind: "not_found", message: "no project" } }
      }
      const token = `tok_${projectId}_${versionId}`
      shares.set(token, { projectId, versionId })
      return {
        ok: true,
        value: { token, projectId, versionId, createdAt: "2026-08-06T00:00:00.000Z", revokedAt: null },
      }
    },
    async revokeShare(token: string): Promise<FakeStorageResult<void>> {
      shares.delete(token)
      return { ok: true, value: undefined }
    },
  }
}

let fakeStore: ReturnType<typeof makeFakeStore>
vi.mock("@previz/storage", () => ({
  createProjectStoreFromEnv: () => fakeStore,
}))

const OWNER = "owner-session"
const PROJECT_ID = "project-1"

function seedOneVersion(): Version[] {
  return [
    createVersion({
      id: "version-1",
      projectId: PROJECT_ID,
      history: [],
      graph: alleyEncounter,
      origin: { kind: "generate", prompt: "골목 프롬프트" },
      createdAt: "2026-08-01T00:00:00.000Z",
    }),
  ]
}

describe("F-PS-011 · createShareAction / revokeShareAction analytics", () => {
  beforeEach(() => {
    requireSessionIdMock.mockReset().mockResolvedValue(OWNER)
    trackEventMock.mockReset().mockResolvedValue(undefined)
    fakeStore = makeFakeStore()
    fakeStore.seed(PROJECT_ID, OWNER, seedOneVersion())
  })

  it("F-PS-011 · a successful share creation fires share_created with the pinned version's seq", async () => {
    const { createShareAction } = await import("@/app/studio/[projectId]/actions")
    const result = await createShareAction(PROJECT_ID, "version-1")

    expect(result.ok).toBe(true)
    expect(trackEventMock).toHaveBeenCalledWith({
      name: "share_created",
      ps_sid: OWNER,
      project_id: PROJECT_ID,
      properties: { version_seq: 1 },
    })
  })

  it("F-PS-011 · a failing analytics call never breaks a successful share creation", async () => {
    trackEventMock.mockReset().mockRejectedValue(new Error("sink is down"))
    const { createShareAction } = await import("@/app/studio/[projectId]/actions")
    const result = await createShareAction(PROJECT_ID, "version-1")

    expect(result).toEqual({ ok: true, token: "tok_project-1_version-1" })
  })

  it("F-PS-011 · revoking a share fires share_revoked with a sha256 hash of the token, never the raw token", async () => {
    const { sha256Hex } = await import("@/lib/analytics/hash")
    const expectedHash = await sha256Hex("tok_abc")

    const { revokeShareAction } = await import("@/app/studio/[projectId]/actions")
    const result = await revokeShareAction("tok_abc", PROJECT_ID)

    expect(result.ok).toBe(true)
    expect(trackEventMock).toHaveBeenCalledWith({
      name: "share_revoked",
      ps_sid: OWNER,
      project_id: PROJECT_ID,
      properties: { share_id_hash: expectedHash },
    })
    // The hash is 64 lowercase hex chars, structurally never equal to the
    // raw token — asserted directly rather than re-indexing the mock call.
    expect(expectedHash).not.toBe("tok_abc")
    expect(expectedHash).toMatch(/^[0-9a-f]{64}$/)
  })

  it("F-PS-011 · a failing analytics call never breaks a successful revoke", async () => {
    trackEventMock.mockReset().mockRejectedValue(new Error("sink is down"))
    const { revokeShareAction } = await import("@/app/studio/[projectId]/actions")
    const result = await revokeShareAction("tok_abc", PROJECT_ID)

    expect(result).toEqual({ ok: true })
  })
})
