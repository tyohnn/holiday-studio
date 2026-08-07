import { beforeEach, describe, expect, it, vi } from "vitest"
import { createVersion, restoreForward, type Version } from "@previz/scene-graph"
import { alleyEncounter, singleActorMonologue } from "@previz/scene-graph/fixtures"

/**
 * `app/studio/[projectId]/actions.ts`'s `restoreVersionAction` (F-PS-007 /
 * US-PS-007), previously untested (docs/audit/00-summary.md §G-9c).
 *
 * The fake store below is not a hand-rolled approximation of ownership/
 * history semantics — it implements `restoreVersion` with the *real*
 * `restoreForward` from `@previz/scene-graph` (the exact function
 * `packages/storage/src/project-store.ts`'s real implementation calls),
 * so "복원이 기존 이력을 삭제하지 않는다" and "새 최신 버전으로 이어붙는다"
 * are genuinely exercised here, not just asserted against a mock's
 * pre-programmed return value. Only the ownership check itself is
 * reimplemented (a plain session-id comparison) — that's `@previz/storage`'s
 * own concern (`requireOwnedProject`, project-store.ts), not
 * `@previz/scene-graph`'s, and `packages/**` is out of scope for this task.
 */

const revalidatePathMock = vi.fn()
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
}))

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

  return {
    seed(projectId: string, ownerSessionId: string, history: Version[]) {
      ownerByProject.set(projectId, ownerSessionId)
      historyByProject.set(projectId, history)
    },
    historyOf(projectId: string): Version[] {
      return historyByProject.get(projectId) ?? []
    },
    async listVersions(
      projectId: string,
      ownerSessionId: string
    ): Promise<FakeStorageResult<Version[]>> {
      if (ownerByProject.get(projectId) !== ownerSessionId) {
        return {
          ok: false,
          error: { kind: "not_found", message: `listVersions: no project "${projectId}" owned by this session.` },
        }
      }
      return { ok: true, value: historyByProject.get(projectId) ?? [] }
    },
    async restoreVersion(input: {
      projectId: string
      ownerSessionId: string
      versionId: string
      newVersionId: string
      createdAt: string
    }): Promise<FakeStorageResult<Version>> {
      // Ownership gate (mirrors `requireOwnedProject` in
      // `packages/storage/src/project-store.ts`): a project neither owned
      // by, nor visible to, another session — existence is not leaked.
      if (ownerByProject.get(input.projectId) !== input.ownerSessionId) {
        return {
          ok: false,
          error: {
            kind: "not_found",
            message: `restoreVersion: no project "${input.projectId}" owned by this session.`,
          },
        }
      }

      const history = historyByProject.get(input.projectId) ?? []
      const restored = restoreForward(history, input.versionId, {
        newVersionId: input.newVersionId,
        createdAt: input.createdAt,
      })
      if (!restored.ok) {
        return { ok: false, error: { kind: "not_found", message: restored.message } }
      }

      historyByProject.set(input.projectId, [...history, restored.version])
      return { ok: true, value: restored.version }
    },
  }
}

let fakeStore: ReturnType<typeof makeFakeStore>
vi.mock("@previz/storage", () => ({
  createProjectStoreFromEnv: () => fakeStore,
}))

const OWNER = "owner-session"
const OTHER = "other-session"
const PROJECT_ID = "project-1"

function seedTwoVersionHistory(): Version[] {
  const v1 = createVersion({
    id: "version-1",
    projectId: PROJECT_ID,
    history: [],
    graph: alleyEncounter,
    origin: { kind: "generate", prompt: "골목 프롬프트" },
    createdAt: "2026-08-01T00:00:00.000Z",
  })
  const v2 = createVersion({
    id: "version-2",
    projectId: PROJECT_ID,
    history: [v1],
    graph: singleActorMonologue,
    origin: { kind: "revise", prompt: "다르게 해줘", ops: [] },
    createdAt: "2026-08-02T00:00:00.000Z",
  })
  return [v1, v2]
}

describe("F-PS-007 / US-PS-007 · restoreVersionAction", () => {
  beforeEach(() => {
    revalidatePathMock.mockReset()
    requireSessionIdMock.mockReset()
    trackEventMock.mockReset().mockResolvedValue(undefined)
    fakeStore = makeFakeStore()
  })

  it("F-PS-007 · the owner can restore an earlier version — it succeeds and revalidates the Studio page", async () => {
    requireSessionIdMock.mockResolvedValue(OWNER)
    fakeStore.seed(PROJECT_ID, OWNER, seedTwoVersionHistory())

    const { restoreVersionAction } = await import("@/app/studio/[projectId]/actions")
    const result = await restoreVersionAction(PROJECT_ID, "version-1")

    expect(result).toEqual({ ok: true })
    expect(revalidatePathMock).toHaveBeenCalledWith(`/studio/${PROJECT_ID}`)
  })

  it("F-PS-007 · a non-owner cannot restore — the action reports failure without leaking storage internals", async () => {
    requireSessionIdMock.mockResolvedValue(OTHER)
    fakeStore.seed(PROJECT_ID, OWNER, seedTwoVersionHistory())

    const { restoreVersionAction } = await import("@/app/studio/[projectId]/actions")
    const result = await restoreVersionAction(PROJECT_ID, "version-1")

    expect(result.ok).toBe(false)
    expect(result.message).toBeTruthy()
    // The failure surface is a plain user-facing string — never a raw
    // `StorageError.kind`/db message (same "no internal reason codes to
    // the client" rule `createShareAction`'s doc comment states).
    expect(result.message).not.toMatch(/not_found|no project|owned by this session/)
    expect(revalidatePathMock).not.toHaveBeenCalled()

    // And the attempt left history exactly as it was — a rejected restore
    // is a no-op, not a partial write.
    expect(fakeStore.historyOf(PROJECT_ID)).toHaveLength(2)
  })

  it("F-PS-007 · restoring does not destroy history — it appends a new latest version, and every prior version/graph is unchanged", async () => {
    requireSessionIdMock.mockResolvedValue(OWNER)
    const seeded = seedTwoVersionHistory()
    fakeStore.seed(PROJECT_ID, OWNER, seeded)

    const { restoreVersionAction } = await import("@/app/studio/[projectId]/actions")
    const result = await restoreVersionAction(PROJECT_ID, "version-1")
    expect(result.ok).toBe(true)

    const history = fakeStore.historyOf(PROJECT_ID)
    // Append-only: 2 originals + 1 new restore — nothing removed, nothing
    // overwritten in place.
    expect(history).toHaveLength(3)
    expect(history[0]).toEqual(seeded[0])
    expect(history[1]).toEqual(seeded[1])

    const restoredVersion = history[2]!
    expect(restoredVersion.id).not.toBe("version-1")
    expect(restoredVersion.id).not.toBe("version-2")
    expect(restoredVersion.seq).toBe(3)
    expect(restoredVersion.origin).toEqual({ kind: "restore", fromVersionId: "version-1" })
    // It's a genuine clone of version-1's graph, not a reference to it —
    // restoring version-1 again later must not be able to mutate this copy.
    expect(restoredVersion.graph).toEqual(alleyEncounter)
    expect(restoredVersion.graph).not.toBe(seeded[0]!.graph)
  })

  it("F-PS-007 · restoring a version id that doesn't exist for the project fails cleanly, leaving history untouched", async () => {
    requireSessionIdMock.mockResolvedValue(OWNER)
    fakeStore.seed(PROJECT_ID, OWNER, seedTwoVersionHistory())

    const { restoreVersionAction } = await import("@/app/studio/[projectId]/actions")
    const result = await restoreVersionAction(PROJECT_ID, "version-does-not-exist")

    expect(result.ok).toBe(false)
    expect(revalidatePathMock).not.toHaveBeenCalled()
    expect(fakeStore.historyOf(PROJECT_ID)).toHaveLength(2)
  })

  it("F-PS-011 · a successful restore fires version_restored with the source version's seq and the brand-new version's seq", async () => {
    requireSessionIdMock.mockResolvedValue(OWNER)
    fakeStore.seed(PROJECT_ID, OWNER, seedTwoVersionHistory())

    const { restoreVersionAction } = await import("@/app/studio/[projectId]/actions")
    await restoreVersionAction(PROJECT_ID, "version-1")

    expect(trackEventMock).toHaveBeenCalledWith({
      name: "version_restored",
      ps_sid: OWNER,
      project_id: PROJECT_ID,
      properties: { restored_from_version_seq: 1, new_version_seq: 3 },
    })
  })

  it("F-PS-011 · a failed restore never fires version_restored", async () => {
    requireSessionIdMock.mockResolvedValue(OTHER)
    fakeStore.seed(PROJECT_ID, OWNER, seedTwoVersionHistory())

    const { restoreVersionAction } = await import("@/app/studio/[projectId]/actions")
    await restoreVersionAction(PROJECT_ID, "version-1")

    expect(trackEventMock).not.toHaveBeenCalled()
  })

  it("F-PS-011 · a failing analytics call never breaks a successful restore", async () => {
    requireSessionIdMock.mockResolvedValue(OWNER)
    fakeStore.seed(PROJECT_ID, OWNER, seedTwoVersionHistory())
    trackEventMock.mockReset().mockRejectedValue(new Error("sink is down"))

    const { restoreVersionAction } = await import("@/app/studio/[projectId]/actions")
    const result = await restoreVersionAction(PROJECT_ID, "version-1")

    expect(result).toEqual({ ok: true })
  })
})
