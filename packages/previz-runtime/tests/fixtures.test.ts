import { describe, expect, it } from "vitest"
import { alleyEncounter, maxBounds, singleActorMonologue } from "@previz/scene-graph/fixtures"
import type { SceneGraph } from "@previz/scene-graph"
import { evaluate } from "../src/evaluate.js"

const FIXTURES: Array<{ name: string; graph: SceneGraph }> = [
  { name: "alley-encounter", graph: alleyEncounter },
  { name: "single-actor-monologue", graph: singleActorMonologue },
  { name: "max-bounds", graph: maxBounds },
]

const SAMPLE_FRACTIONS = [0, 0.25, 0.5, 0.75, 1]

describe("F-PS-003 · 고정 fixture 3개가 동일하게 재생된다", () => {
  for (const { name, graph } of FIXTURES) {
    for (const fraction of SAMPLE_FRACTIONS) {
      const t = fraction * graph.meta.totalDurationSec
      it(`F-PS-003 · ${name} @ t=${fraction}×duration (${t}s) matches its snapshot`, () => {
        const frame = evaluate(graph, t)
        expect(frame).toMatchSnapshot()
      })
    }
  }
})
