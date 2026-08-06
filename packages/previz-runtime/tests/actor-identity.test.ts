import { describe, expect, it } from "vitest"
import { alleyEncounter, singleActorMonologue } from "@previz/scene-graph/fixtures"
import { evaluate } from "../src/evaluate.js"

describe("F-PS-006 · actor id는 FrameState 전체에서 안정적인 키다", () => {
  it("F-PS-006 · FrameState.actors is keyed by exactly the graph's actor ids at every t", () => {
    const samples = [0, alleyEncounter.meta.totalDurationSec / 2, alleyEncounter.meta.totalDurationSec]
    const expectedIds = alleyEncounter.actors.map((a) => a.id).sort()
    for (const t of samples) {
      const frame = evaluate(alleyEncounter, t)
      expect(Object.keys(frame.actors).sort()).toStrictEqual(expectedIds)
    }
  })

  it("F-PS-006 · a single-actor graph's FrameState only ever has that one actor id", () => {
    const frame = evaluate(singleActorMonologue, singleActorMonologue.meta.totalDurationSec / 2)
    expect(Object.keys(frame.actors)).toStrictEqual(["actor_a"])
  })
})
