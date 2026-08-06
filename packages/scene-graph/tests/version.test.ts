import { describe, expect, it } from "vitest"
import { alleyEncounter, singleActorMonologue } from "../fixtures/index.js"
import { createVersion, restoreForward, type Version } from "../src/version.js"

describe("createVersion", () => {
  it("01-scene-graph §5 · starts at seq 1 for a project with no history", () => {
    const v = createVersion({
      id: "v1",
      projectId: "proj_1",
      history: [],
      graph: alleyEncounter,
      origin: { kind: "generate", prompt: "test" },
      createdAt: "2026-01-01T00:00:00.000Z",
    })
    expect(v.seq).toBe(1)
  })

  it("01-scene-graph §5 · increments seq per project, ignoring other projects' versions", () => {
    const history: Version[] = [
      createVersion({
        id: "v1",
        projectId: "proj_1",
        history: [],
        graph: alleyEncounter,
        origin: { kind: "generate", prompt: "test" },
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
      createVersion({
        id: "other_v1",
        projectId: "proj_other",
        history: [],
        graph: singleActorMonologue,
        origin: { kind: "generate", prompt: "other project" },
        createdAt: "2026-01-01T00:00:00.000Z",
      }),
    ]

    const v2 = createVersion({
      id: "v2",
      projectId: "proj_1",
      history,
      graph: alleyEncounter,
      origin: { kind: "revise", prompt: "closer", ops: [] },
      createdAt: "2026-01-02T00:00:00.000Z",
    })

    expect(v2.seq).toBe(2)
  })
})

describe("restoreForward", () => {
  it("F-PS-007 · 복원이 기존 이력을 삭제하지 않는다 (actor id 보존 포함)", () => {
    const v1 = createVersion({
      id: "v1",
      projectId: "proj_1",
      history: [],
      graph: alleyEncounter,
      origin: { kind: "generate", prompt: "test" },
      createdAt: "2026-01-01T00:00:00.000Z",
    })
    const history = [v1]

    const result = restoreForward(history, "v1", {
      newVersionId: "v2",
      createdAt: "2026-01-02T00:00:00.000Z",
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return

    const newHistory = [...history, result.version]
    expect(newHistory).toHaveLength(2)
    // Original entry is untouched — append-only.
    expect(history).toHaveLength(1)
    expect(history[0]).toEqual(v1)

    expect(result.version.origin).toEqual({
      kind: "restore",
      fromVersionId: "v1",
    })
    expect(result.version.seq).toBe(2)
    expect(result.version.graph.actors.map((a) => a.id)).toEqual(
      alleyEncounter.actors.map((a) => a.id)
    )
    expect(result.version.graph).toEqual(v1.graph)
  })

  it("01-scene-graph §5 · fails cleanly for an unknown versionId instead of throwing", () => {
    const result = restoreForward([], "does-not-exist", {
      newVersionId: "v2",
      createdAt: "2026-01-02T00:00:00.000Z",
    })
    expect(result.ok).toBe(false)
  })
})
