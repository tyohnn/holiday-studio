import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * `app/works/actions.ts`'s `deleteProjectAction` (F-PS-010, closing
 * `docs/audit/00-summary.md` §G-4's seam now that `ProjectStore.deleteProject`
 * exists). Ownership scoping is `ProjectStore.getProject`'s job — already
 * covered by `@previz/storage`'s own tests — this suite is about what the
 * action does with `getProject`/`deleteProject`'s results.
 */

const requireSessionIdMock = vi.fn()
vi.mock("@/lib/session", () => ({
  requireSessionId: () => requireSessionIdMock(),
}))

const revalidatePathMock = vi.fn()
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePathMock(path),
}))

const getProjectMock = vi.fn()
const deleteProjectMock = vi.fn()
vi.mock("@previz/storage", () => ({
  createProjectStoreFromEnv: () => ({
    getProject: (...args: unknown[]) => getProjectMock(...args),
    deleteProject: (...args: unknown[]) => deleteProjectMock(...args),
  }),
}))

const OWNER = "owner-session"
const PROJECT_ID = "project-1"

describe("F-PS-010 · deleteProjectAction", () => {
  beforeEach(() => {
    requireSessionIdMock.mockReset().mockResolvedValue(OWNER)
    revalidatePathMock.mockReset()
    getProjectMock.mockReset()
    deleteProjectMock.mockReset()
  })

  it("F-PS-010 · a project the caller owns is deleted, and /works is revalidated", async () => {
    getProjectMock.mockResolvedValue({ ok: true, value: { id: PROJECT_ID, ownerSessionId: OWNER } })
    deleteProjectMock.mockResolvedValue({ ok: true, value: undefined })

    const { deleteProjectAction } = await import("@/app/works/actions")
    const result = await deleteProjectAction(PROJECT_ID)

    expect(result).toEqual({ ok: true })
    expect(deleteProjectMock).toHaveBeenCalledWith(PROJECT_ID, OWNER)
    expect(revalidatePathMock).toHaveBeenCalledWith("/works")
  })

  it("F-PS-010 · a project that doesn't exist (or isn't owned by this session) is never deleted — indistinguishable failure, no internal reason code leaked", async () => {
    getProjectMock.mockResolvedValue({ ok: true, value: null })

    const { deleteProjectAction } = await import("@/app/works/actions")
    const result = await deleteProjectAction(PROJECT_ID)

    expect(result.ok).toBe(false)
    expect(result.message).toBeTruthy()
    expect(deleteProjectMock).not.toHaveBeenCalled()
    expect(revalidatePathMock).not.toHaveBeenCalled()
  })

  it("F-PS-010 · a storage failure during delete is reported as a plain user-facing failure, not a raw StorageError", async () => {
    getProjectMock.mockResolvedValue({ ok: true, value: { id: PROJECT_ID, ownerSessionId: OWNER } })
    deleteProjectMock.mockResolvedValue({
      ok: false,
      error: { kind: "db_error", op: "deleteProject", message: "connection refused" },
    })

    const { deleteProjectAction } = await import("@/app/works/actions")
    const result = await deleteProjectAction(PROJECT_ID)

    expect(result.ok).toBe(false)
    expect(result.message).not.toMatch(/connection refused|db_error/)
    expect(revalidatePathMock).not.toHaveBeenCalled()
  })

  it("F-PS-010 · getProject itself failing (storage error, not \"not found\") is also reported as a clean failure", async () => {
    getProjectMock.mockResolvedValue({
      ok: false,
      error: { kind: "db_error", op: "getProject", message: "connection refused" },
    })

    const { deleteProjectAction } = await import("@/app/works/actions")
    const result = await deleteProjectAction(PROJECT_ID)

    expect(result.ok).toBe(false)
    expect(deleteProjectMock).not.toHaveBeenCalled()
  })
})
