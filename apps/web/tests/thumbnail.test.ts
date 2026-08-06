import { describe, expect, it } from "vitest"
import {
  alleyEncounter,
  maxBounds,
  singleActorMonologue,
} from "@previz/scene-graph/fixtures"

import { projectSceneThumbnail } from "@/lib/works/thumbnail"

describe("F-PS-010 · projectSceneThumbnail (D-06 no-thumbnail-column)", () => {
  it("F-PS-010 · is deterministic — same graph in, deep-equal thumbnail out", () => {
    const first = projectSceneThumbnail(alleyEncounter)
    const second = projectSceneThumbnail(alleyEncounter)
    expect(second).toEqual(first)
  })

  it("F-PS-010 · every projected actor stays within the 0..1 percentage bounds an <svg> viewBox can plot directly", () => {
    for (const graph of [alleyEncounter, singleActorMonologue, maxBounds]) {
      const thumbnail = projectSceneThumbnail(graph)
      for (const actor of thumbnail.actors) {
        expect(actor.xPct).toBeGreaterThanOrEqual(0)
        expect(actor.xPct).toBeLessThanOrEqual(1)
        expect(actor.yPct).toBeGreaterThanOrEqual(0)
        expect(actor.yPct).toBeLessThanOrEqual(1)
        expect(actor.scale).toBeGreaterThan(0)
      }
    }
  })

  it("F-PS-006 · each projected actor carries its own colorTag hex and label, never a generic placeholder", () => {
    const thumbnail = projectSceneThumbnail(alleyEncounter)
    expect(thumbnail.actors.length).toBeGreaterThan(0)
    for (const actor of thumbnail.actors) {
      const sourceActor = alleyEncounter.actors.find((a) => a.id === actor.id)
      expect(sourceActor).toBeDefined()
      expect(actor.hex).toBe(sourceActor?.colorTag.hex)
      expect(actor.label).toBe(sourceActor?.label)
    }
  })

  it("F-PS-010 · background/ground colors vary with the graph's environment preset, not a single hardcoded value", () => {
    const interiorLike = projectSceneThumbnail(alleyEncounter)
    const other = projectSceneThumbnail(maxBounds)
    // Not asserting exact hexes (fixture content may change) — only that
    // this is actually derived from `graph.environment`, not a constant.
    expect(interiorLike.groundHex).toBe(alleyEncounter.environment.ground.color)
    expect(other.groundHex).toBe(maxBounds.environment.ground.color)
  })

  it("F-PS-010 · single-actor fixture projects exactly one actor", () => {
    const thumbnail = projectSceneThumbnail(singleActorMonologue)
    expect(thumbnail.actors.length).toBe(singleActorMonologue.actors.length)
  })
})
