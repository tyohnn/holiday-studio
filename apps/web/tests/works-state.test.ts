import { describe, expect, it } from "vitest"
import type { Project, StorageResult } from "@previz/storage"

import { resolveWorksViewState, sortProjectsByRecency } from "@/lib/works/works-state"

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: "project-1",
    ownerSessionId: "session-1",
    title: "골목에서 마주친 인사",
    sourcePrompt: "골목에서 두 사람이 마주치는 장면",
    status: "ready",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...overrides,
  }
}

describe("F-PS-010 · resolveWorksViewState", () => {
  it("F-PS-010 · a storage failure resolves to the error state (오류 상태)", () => {
    const result: StorageResult<Project[]> = {
      ok: false,
      error: { kind: "db_error", op: "listProjects", message: "connection refused" },
    }
    expect(resolveWorksViewState(result)).toEqual({ kind: "error" })
  })

  it("F-PS-010 · an empty list resolves to the empty state (빈 상태)", () => {
    const result: StorageResult<Project[]> = { ok: true, value: [] }
    expect(resolveWorksViewState(result)).toEqual({ kind: "empty" })
  })

  it("F-PS-010 · a nonempty list resolves to ready, sorted most-recently-updated first", () => {
    const older = makeProject({ id: "p-older", updatedAt: "2026-08-01T00:00:00.000Z" })
    const newer = makeProject({ id: "p-newer", updatedAt: "2026-08-05T00:00:00.000Z" })
    const result: StorageResult<Project[]> = { ok: true, value: [older, newer] }

    const state = resolveWorksViewState(result)
    expect(state.kind).toBe("ready")
    if (state.kind !== "ready") throw new Error("unreachable")
    expect(state.projects.map((p) => p.id)).toEqual(["p-newer", "p-older"])
  })
})

describe("F-PS-010 · sortProjectsByRecency", () => {
  it("F-PS-010 · 최근 수정 순으로 정렬된다", () => {
    const a = makeProject({ id: "a", updatedAt: "2026-08-01T00:00:00.000Z" })
    const b = makeProject({ id: "b", updatedAt: "2026-08-03T00:00:00.000Z" })
    const c = makeProject({ id: "c", updatedAt: "2026-08-02T00:00:00.000Z" })

    expect(sortProjectsByRecency([a, b, c]).map((p) => p.id)).toEqual(["b", "c", "a"])
  })

  it("F-PS-010 · does not mutate the input array", () => {
    const a = makeProject({ id: "a", updatedAt: "2026-08-01T00:00:00.000Z" })
    const b = makeProject({ id: "b", updatedAt: "2026-08-03T00:00:00.000Z" })
    const input = [a, b]

    sortProjectsByRecency(input)
    expect(input).toEqual([a, b])
  })
})
