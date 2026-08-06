import { describe, expect, it } from "vitest"
import { alleyEncounter, maxBounds, singleActorMonologue } from "@previz/scene-graph/fixtures"
import type { SceneGraph } from "@previz/scene-graph"
import { evaluate } from "../src/evaluate.js"

const FIXTURES: Array<{ name: string; graph: SceneGraph }> = [
  { name: "alley-encounter", graph: alleyEncounter },
  { name: "single-actor-monologue", graph: singleActorMonologue },
  { name: "max-bounds", graph: maxBounds },
]

describe("F-PS-003 · evaluate는 graph를 변형하지 않는다 (데이터 규칙)", () => {
  for (const { name, graph } of FIXTURES) {
    it(`F-PS-003 · ${name}: graph is deep-equal before and after many evaluate() calls`, () => {
      const before = structuredClone(graph)

      const steps = 13
      for (let i = 0; i < steps; i++) {
        const t = (i / (steps - 1)) * graph.meta.totalDurationSec
        evaluate(graph, t, { reducedMotion: i % 2 === 0 })
      }

      expect(graph).toStrictEqual(before)
    })
  }

  it("F-PS-003 · a frozen graph can be evaluated without throwing (no mutation is even attempted)", () => {
    const frozen = deepFreeze(structuredClone(alleyEncounter))
    expect(() => evaluate(frozen, alleyEncounter.meta.totalDurationSec / 2)).not.toThrow()
  })
})

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>
    for (const key of Object.getOwnPropertyNames(record)) {
      deepFreeze(record[key])
    }
    Object.freeze(record)
  }
  return value
}
