/**
 * The observation tools (`04-agent.md` §2). Deterministic — no model call, no
 * network, no clock — so they run in the default CI layer (D-10's "결정론 층").
 *
 * Why they exist: `revise_scene` emits ops blind. `applyPatch` tells the
 * agent whether a patch was structurally legal, never whether the result
 * shows anything — which is how a shot framing 561,600 pixels of background
 * passed 208 tests in v0.1. Adding action granularity would not have caught
 * that; only observation does. These two tools give the `WorkflowAgent` loop
 * something to converge on: propose ops -> apply -> observe -> correct.
 */

import { describe, expect, it } from "vitest"
import { alleyEncounter, singleActorMonologue } from "@previz/scene-graph/fixtures"
import { applyPatch } from "@previz/scene-graph"
import { checkFraming, inspectScene } from "../src/observe"

describe("inspect_scene (F-PS-005 · 관측)", () => {
  it("F-PS-005 · 배우·소품·샷을 모델이 op으로 지목할 수 있는 id와 함께 요약한다", () => {
    const report = inspectScene(alleyEncounter)

    // Every id the model would need to target must be present, or the
    // summary is useless as revision context.
    for (const actor of alleyEncounter.actors) {
      expect(report.actors.map((a) => a.id)).toContain(actor.id)
    }
    for (const shot of alleyEncounter.shots) {
      expect(report.shots.map((s) => s.id)).toContain(shot.id)
    }
    expect(report.totalDurationSec).toBe(alleyEncounter.meta.totalDurationSec)
  })

  it("F-PS-005 · 샷마다 카메라 의도와 수동 offset 여부를 보고한다", () => {
    const nudged = applyPatch(singleActorMonologue, [
      { op: "nudge_camera", shotId: "shot_1", axis: "in", meters: 1.5 },
    ])
    expect(nudged.ok).toBe(true)
    if (!nudged.ok) return

    const before = inspectScene(singleActorMonologue).shots[0]
    const after = inspectScene(nudged.graph).shots[0]
    expect(before?.manualOffset).toBeUndefined()
    // The agent must be able to see that a human already adjusted this
    // camera by hand — otherwise it can't reason about "왜 이 위치인가".
    expect(after?.manualOffset?.forward).toBeCloseTo(1.5, 6)
  })

  it("F-PS-005 · 요약은 그래프 전체 JSON보다 짧다 (컨텍스트 예산)", () => {
    const full = JSON.stringify(alleyEncounter).length
    const summary = JSON.stringify(inspectScene(alleyEncounter)).length
    expect(summary).toBeLessThan(full)
  })
})

describe("check_framing (F-PS-005 · 관측)", () => {
  it("F-PS-005 · shotId를 주면 해당 샷의 프레이밍을 보고한다", () => {
    const result = checkFraming(singleActorMonologue, "shot_1")
    expect(result.kind).toBe("shot")
    if (result.kind !== "shot") return
    expect(result.report.found).toBe(true)
    expect(result.report.framed).toBe(true)
  })

  it("F-PS-005 · shotId를 생략하면 전체 샷을 보고한다", () => {
    const result = checkFraming(alleyEncounter)
    expect(result.kind).toBe("graph")
    if (result.kind !== "graph") return
    expect(result.report.shots).toHaveLength(alleyEncounter.shots.length)
  })

  it("F-PS-005 · 과도한 당김을 cropped로 보고해 에이전트가 스스로 교정할 수 있다", () => {
    const patched = applyPatch(singleActorMonologue, [
      { op: "nudge_camera", shotId: "shot_1", axis: "in", meters: 2 },
    ])
    expect(patched.ok).toBe(true)
    if (!patched.ok) return

    const result = checkFraming(patched.graph, "shot_1")
    expect(result.kind).toBe("shot")
    if (result.kind !== "shot") return
    expect(result.report.start.fit).toBe("cropped")
  })

  it("F-PS-005 · 존재하지 않는 shotId는 던지지 않고 found=false로 답한다", () => {
    const result = checkFraming(singleActorMonologue, "shot_없음")
    expect(result.kind).toBe("shot")
    if (result.kind !== "shot") return
    expect(result.report.found).toBe(false)
  })
})
