import { describe, expect, it } from "vitest"
import { alleyEncounter, maxBounds, singleActorMonologue } from "@previz/scene-graph/fixtures"
import type { SceneGraph } from "@previz/scene-graph"
import { evaluate } from "../src/evaluate.js"

const FIXTURES: Array<{ name: string; graph: SceneGraph }> = [
  { name: "alley-encounter", graph: alleyEncounter },
  { name: "single-actor-monologue", graph: singleActorMonologue },
  { name: "max-bounds", graph: maxBounds },
]

describe("F-PS-003 · 결정론 — 같은 t를 두 번, 역순 호출해도 동일하다", () => {
  for (const { name, graph } of FIXTURES) {
    it(`F-PS-003 · ${name}: same t called twice yields deep-equal FrameState`, () => {
      const t = graph.meta.totalDurationSec * 0.37
      const first = evaluate(graph, t)
      const second = evaluate(graph, t)
      expect(second).toStrictEqual(first)
    })

    it(`F-PS-003 · ${name}: evaluating a sequence of t values in reverse order yields the same frames as forward order`, () => {
      const steps = 17
      const ts = Array.from(
        { length: steps },
        (_, i) => (i / (steps - 1)) * graph.meta.totalDurationSec
      )

      const forward = ts.map((t) => evaluate(graph, t))
      const reverseTs = [...ts].reverse()
      const reverseResults = reverseTs.map((t) => evaluate(graph, t))
      // Re-order the reverse-evaluated results back into forward order for comparison.
      const reorderedToForward = [...reverseResults].reverse()

      expect(reorderedToForward).toStrictEqual(forward)
    })
  }
})
