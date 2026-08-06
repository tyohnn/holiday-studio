import { describe, expect, it } from "vitest"
import {
  alleyEncounter,
  maxBounds,
  singleActorMonologue,
} from "../fixtures/index.js"
import { SceneGraphSchema } from "../src/schema.js"
import { validate } from "../src/validate.js"

describe("fixtures", () => {
  const fixtures = {
    "alley-encounter": alleyEncounter,
    "single-actor-monologue": singleActorMonologue,
    "max-bounds": maxBounds,
  }

  for (const [name, graph] of Object.entries(fixtures)) {
    it(`F-PS-003 · 고정 fixture 3개가 동일하게 재생된다 — ${name} parses cleanly via SceneGraphSchema`, () => {
      const parsed = SceneGraphSchema.safeParse(graph)
      expect(parsed.success).toBe(true)
    })

    it(`F-PS-003 · 고정 fixture 3개가 동일하게 재생된다 — ${name} validates clean`, () => {
      const result = validate(graph)
      if (!result.valid) {
        // Surface issues in the failure message for easier debugging.
        throw new Error(
          `${name} failed validation:\n${JSON.stringify(result.issues, null, 2)}`
        )
      }
      expect(result.valid).toBe(true)
    })
  }

  it("01-scene-graph §7 · max-bounds sits at the documented upper bounds", () => {
    expect(maxBounds.actors).toHaveLength(2)
    expect(maxBounds.shots).toHaveLength(3)
    expect(maxBounds.props).toHaveLength(5)
    expect(maxBounds.meta.totalDurationSec).toBe(15)

    const cornerProp = maxBounds.props.find((p) => p.id === "prop_5")
    expect(cornerProp?.position).toEqual([20, 10, -20])

    const cornerShot = maxBounds.shots[2]
    expect(cornerShot?.camera.start.fovDeg).toBe(75)
  })
})
