import { describe, expect, it } from "vitest"
import { alleyEncounter, maxBounds, singleActorMonologue } from "@previz/scene-graph/fixtures"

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
