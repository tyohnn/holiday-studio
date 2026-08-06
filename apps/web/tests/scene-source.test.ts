import { beforeEach, describe, expect, it, vi } from "vitest"
import { alleyEncounter, maxBounds, singleActorMonologue } from "@previz/scene-graph/fixtures"
import type { Version } from "@previz/scene-graph"

import { getSceneGraphForProject } from "@/lib/studio/scene-source"

describe("F-PS-002/F-PS-007 seam · getSceneGraphForProject", () => {
  it("resolves known fixture slugs to their matching fixture", () => {
    expect(getSceneGraphForProject("alley-encounter")).toBe(alleyEncounter)
    expect(getSceneGraphForProject("single-actor-monologue")).toBe(singleActorMonologue)
    expect(getSceneGraphForProject("max-bounds")).toBe(maxBounds)
  })

  it("falls back to alley-encounter for an unknown project id (e.g. a crypto.randomUUID() from Compose)", () => {
    expect(getSceneGraphForProject("3f9b6b0e-6c2e-4c3a-9d3a-8a1e6b6b2b9a")).toBe(alleyEncounter)
  })

  it("always returns a graph with at least one shot and one actor (never an empty stub)", () => {
    const graph = getSceneGraphForProject("anything")
    expect(graph.shots.length).toBeGreaterThan(0)
    expect(graph.actors.length).toBeGreaterThan(0)
  })
})

// --- loadSceneSource (storage-backed path) ---------------------------------

const getProjectMock = vi.fn()
const listVersionsMock = vi.fn()

vi.mock("@previz/storage", () => ({
  createProjectStoreFromEnv: () => ({
    getProject: getProjectMock,
    listVersions: listVersionsMock,
  }),
}))

function makeVersion(overrides: Partial<Version> = {}): Version {
  return {
    id: "version-1",
    projectId: "project-1",
    seq: 1,
    graph: alleyEncounter,
    origin: { kind: "generate", prompt: "test prompt" },
    clampReports: [],
    createdAt: "2026-08-06T00:00:00.000Z",
    ...overrides,
  }
}

describe("F-PS-002/F-PS-007 · loadSceneSource", () => {
  beforeEach(() => {
    getProjectMock.mockReset()
    listVersionsMock.mockReset()
  })

  it("F-PS-007 · fixture slugs resolve without ever touching storage, even with no session", async () => {
    const { loadSceneSource } = await import("@/lib/studio/scene-source")
    const result = await loadSceneSource("alley-encounter", null)

    expect(result).toEqual({ kind: "fixture", graph: alleyEncounter })
    expect(getProjectMock).not.toHaveBeenCalled()
  })

  it("F-PS-002/F-PS-007 · a real project id with no session yet resolves to not_found (never leaks existence)", async () => {
    const { loadSceneSource } = await import("@/lib/studio/scene-source")
    const result = await loadSceneSource("00000000-0000-0000-0000-000000000000", null)

    expect(result).toEqual({ kind: "not_found" })
    expect(getProjectMock).not.toHaveBeenCalled()
  })

  it("F-PS-002/F-PS-007 · an unowned or nonexistent project id resolves to not_found", async () => {
    getProjectMock.mockResolvedValue({ ok: true, value: null })
    const { loadSceneSource } = await import("@/lib/studio/scene-source")

    const result = await loadSceneSource("project-1", "session-1")
    expect(result).toEqual({ kind: "not_found" })
  })

  it("US-PS-002 · a project with zero stored versions resolves to pending (generation presumably in flight)", async () => {
    getProjectMock.mockResolvedValue({ ok: true, value: { id: "project-1" } })
    listVersionsMock.mockResolvedValue({ ok: true, value: [] })
    const { loadSceneSource } = await import("@/lib/studio/scene-source")

    const result = await loadSceneSource("project-1", "session-1")
    expect(result).toEqual({ kind: "pending" })
  })

  it("F-PS-007 · a project with versions resolves to the latest (highest seq) version's graph, with full history attached", async () => {
    const v1 = makeVersion({ id: "v1", seq: 1 })
    const v2 = makeVersion({ id: "v2", seq: 2, graph: singleActorMonologue })
    getProjectMock.mockResolvedValue({ ok: true, value: { id: "project-1" } })
    listVersionsMock.mockResolvedValue({ ok: true, value: [v1, v2] })
    const { loadSceneSource } = await import("@/lib/studio/scene-source")

    const result = await loadSceneSource("project-1", "session-1")
    expect(result).toEqual({
      kind: "stored",
      graph: singleActorMonologue,
      versions: [v1, v2],
      latestVersionId: "v2",
    })
  })
})
