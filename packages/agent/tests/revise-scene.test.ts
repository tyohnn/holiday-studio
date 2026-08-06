import { describe, expect, it } from "vitest"
import { materialize, type SceneDraft, type SceneGraph } from "@previz/scene-graph"
import { reviseScene } from "../src/revise-scene.js"
import { createJsonStreamModel } from "./support/mock-model.js"

function baseDraft(): SceneDraft {
  return {
    meta: { title: "테스트 장면", mood: "긴장감" },
    environment: { preset: "exterior" },
    actors: [
      { name: "여자", groundPosition: [-1, -2] },
      { name: "남자", groundPosition: [1, 2] },
    ],
    props: [],
    shots: [
      {
        durationSec: 8,
        camera: {
          framing: "medium",
          move: "static",
          subject: { kind: "actor", ref: 0 },
        },
        beats: [
          { actorRef: 0, action: "idle", params: { action: "idle" }, order: 0 },
          { actorRef: 1, action: "idle", params: { action: "idle" }, order: 0 },
        ],
      },
    ],
  }
}

function baseGraph(): SceneGraph {
  const result = materialize(baseDraft(), { id: "graph-1", sourcePrompt: "비 오는 골목" })
  if (!result.ok) throw new Error("fixture materialize failed: " + result.message)
  return result.graph
}

describe("reviseScene", () => {
  it("F-PS-005 · revise_scene이 그래프 전체가 아니라 PatchOp[]만 낸다", async () => {
    const graph = baseGraph()
    const shotId = graph.shots[0]?.id
    if (!shotId) throw new Error("fixture has no shots")

    const model = createJsonStreamModel([
      { ops: [{ op: "set_camera_framing", shotId, framing: "close" }] },
    ])
    const result = await reviseScene({ graph, utterance: "카메라를 좀 더 가까이", model })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.appliedOps).toEqual([{ op: "set_camera_framing", shotId, framing: "close" }])
    expect(result.graph.shots[0]?.camera.framing).toBe("close")
  })

  it("R-01 최소성 · 카메라만 고친 patch는 actors/props/beats를 바이트 단위로 그대로 둔다", async () => {
    const graph = baseGraph()
    const shotId = graph.shots[0]?.id
    if (!shotId) throw new Error("fixture has no shots")

    const model = createJsonStreamModel([
      { ops: [{ op: "set_camera_framing", shotId, framing: "close" }] },
    ])
    const result = await reviseScene({ graph, utterance: "카메라를 좀 더 가까이", model })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.graph.actors).toEqual(graph.actors)
    expect(result.graph.props).toEqual(graph.props)
    expect(result.graph.shots.map((s) => s.beats)).toEqual(graph.shots.map((s) => s.beats))
  })

  it("F-PS-005 데이터 규칙 · applyPatch 실패는 기존 버전을 그대로 두고 reason code를 반환한다 (dangling shot)", async () => {
    const graph = baseGraph()
    const model = createJsonStreamModel([
      { ops: [{ op: "set_camera_framing", shotId: "shot_does_not_exist", framing: "close" }] },
    ])
    const result = await reviseScene({ graph, utterance: "카메라를 좀 더 가까이", model })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reasonCode).toBe("dangling_reference")
    expect(result.userMessage.length).toBeGreaterThan(0)
    // The input graph object itself must never be mutated by a failed (or successful) revise.
    expect(graph).toEqual(baseGraph())
  })

  it("F-PS-005 · structured output이 파싱조차 안 되면 structured_output_failed을 낸다", async () => {
    const graph = baseGraph()
    const model = createJsonStreamModel([{ rawText: "not json" }])
    const result = await reviseScene({ graph, utterance: "카메라를 좀 더 가까이", model })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reasonCode).toBe("structured_output_failed")
  })

  it("F-PS-005 · actor.id를 바꾸는 op은 애초에 PatchOp 어휘에 없다 (I-11 — 구성으로 강제)", async () => {
    const graph = baseGraph()
    // set_actor_name is the only actor-targeted presentation op; it changes
    // `name`, never `id`. There is no op in the vocabulary that could touch
    // `actor.id` at all — this test documents that absence via the
    // successful op's effect, mirroring 01-scene-graph.md §0's note that
    // "테스트는 검증이 아니라 그 부재를 지킨다."
    const model = createJsonStreamModel([
      { ops: [{ op: "set_actor_name", actorId: "actor_a", name: "새 이름" }] },
    ])
    const result = await reviseScene({ graph, utterance: "첫 번째 배우 이름을 바꿔줘", model })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.graph.actors[0]?.id).toBe(graph.actors[0]?.id)
    expect(result.graph.actors[0]?.name).toBe("새 이름")
  })

  it("clamp 발생 시 ClampReport를 그대로 전달한다 (조용한 축소 금지)", async () => {
    const graph = baseGraph()
    const shotId = graph.shots[0]?.id
    if (!shotId) throw new Error("fixture has no shots")

    // Push the single shot's duration past the 15s cap (I-2) — applyPatch's
    // clamp() stage must scale it back down and report the reduction.
    const model = createJsonStreamModel([
      { ops: [{ op: "set_shot_duration", shotId, durationSec: 40 }] },
    ])
    const result = await reviseScene({ graph, utterance: "이 샷을 훨씬 길게", model })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.graph.meta.totalDurationSec).toBeLessThanOrEqual(15)
    expect(result.clampReports.some((r) => r.rule === "duration_scaled")).toBe(true)
  })
})
