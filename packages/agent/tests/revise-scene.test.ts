import { describe, expect, it } from "vitest"
import { wrapLanguageModel, extractJsonMiddleware } from "ai"
import { materialize, type SceneDraft, type SceneGraph } from "@previz/scene-graph"
import { reviseScene } from "../src/revise-scene"
import { createJsonStreamModel } from "./support/mock-model"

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
      { kind: "ops", ops: [{ op: "set_camera_framing", shotId, framing: "close" }] },
    ])
    const result = await reviseScene({ graph, utterance: "카메라를 좀 더 가까이", model })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.appliedOps).toEqual([{ op: "set_camera_framing", shotId, framing: "close" }])
    expect(result.graph.shots[0]?.camera.framing).toBe("close")
  })

  /**
   * Same bug class as `plan-scene.test.ts`'s fenced-JSON test — the
   * configured model wraps structured output in a markdown code fence, and
   * `reviseScene` has *no* repair pass (see this file's header), so a fenced
   * response fails every single time rather than sometimes. This is the
   * `revise_scene` counterpart to that guard: wraps its own mock model with
   * `wrapLanguageModel({ model, middleware: extractJsonMiddleware() })` —
   * the same call `getDefaultModel()` makes for the default model — so the
   * fix mechanism is exercised deterministically rather than relying on a
   * live model to reproduce fencing on demand. See the report for the
   * captured failing output with the wrap removed.
   */
  it("F-PS-005 · 모델이 마크다운 코드펜스로 감싼 JSON을 반환해도 성공한다", async () => {
    const graph = baseGraph()
    const shotId = graph.shots[0]?.id
    if (!shotId) throw new Error("fixture has no shots")

    const ops = { kind: "ops" as const, ops: [{ op: "set_camera_framing", shotId, framing: "close" }] }
    const fenced = "```json\n" + JSON.stringify(ops) + "\n```"
    const rawModel = createJsonStreamModel([{ rawText: fenced }])
    const model = wrapLanguageModel({ model: rawModel, middleware: extractJsonMiddleware() })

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
      { kind: "ops", ops: [{ op: "set_camera_framing", shotId, framing: "close" }] },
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
      { kind: "ops", ops: [{ op: "set_camera_framing", shotId: "shot_does_not_exist", framing: "close" }] },
    ])
    const result = await reviseScene({ graph, utterance: "카메라를 좀 더 가까이", model })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reasonCode).toBe("dangling_reference")
    expect(result.userMessage.length).toBeGreaterThan(0)
    // The input graph object itself must never be mutated by a failed (or successful) revise.
    expect(graph).toEqual(baseGraph())
  })

  /**
   * Found by the live model run (`deepseek/deepseek-v4-flash-0731`, RM-06):
   * `agent.stream()` can resolve *without throwing* and still leave
   * `result.output` undefined when the model's text parses as JSON but does
   * not match `ReviseSceneOutputSchema`. `reviseScene` read `output.kind`
   * unguarded and died with
   *
   *     TypeError: Cannot read properties of undefined (reading 'kind')
   *         at reviseScene src/revise-scene.ts:106
   *
   * A crash, not a reason code — which breaks `01-scene-graph.md` §6's "어떤
   * 경로로도 조용한 no-op으로 끝나지 않는다" contract in the worst way: the
   * caller gets an exception instead of a user-facing Korean message, so the
   * Studio shows a dead screen rather than an explanation.
   */
  it("F-PS-005 · 스키마에 맞지 않는 출력이 예외가 아니라 structured_output_failed로 끝난다", async () => {
    const graph = baseGraph()
    // An empty completion is the exact shape that produces `output ===
    // undefined` *without* throwing — verified against the installed SDK:
    // whitespace, prose, a bare array and truncated JSON all throw
    // ("No object generated: …") and are caught by the try/catch already;
    // only a zero-length response slips through as undefined.
    const model = createJsonStreamModel([{ rawText: "" }])

    const result = await reviseScene({ graph, utterance: "카메라 가까이", model })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reasonCode).toBe("structured_output_failed")
    expect(result.userMessage.length).toBeGreaterThan(0)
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
      { kind: "ops", ops: [{ op: "set_actor_name", actorId: "actor_a", name: "새 이름" }] },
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
      { kind: "ops", ops: [{ op: "set_shot_duration", shotId, durationSec: 40 }] },
    ])
    const result = await reviseScene({ graph, utterance: "이 샷을 훨씬 길게", model })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.graph.meta.totalDurationSec).toBeLessThanOrEqual(15)
    expect(result.clampReports.some((r) => r.rule === "duration_scaled")).toBe(true)
  })

  // ---------------------------------------------------------------------
  // 04-agent.md §2's decline channel (previously unreachable: ops.min(1)
  // structurally forced the model to invent an op for every request).
  // ---------------------------------------------------------------------

  it("F-PS-005 · a decline response for 더 극적으로 (R-05) surfaces ambiguous_revision — previously unreachable", async () => {
    const graph = baseGraph()
    const model = createJsonStreamModel([
      {
        kind: "decline",
        reasonCode: "ambiguous_revision",
        userMessage: "어떤 부분을 더 극적으로 바꾸고 싶으신지 조금 더 말씀해 주시겠어요?",
      },
    ])
    const result = await reviseScene({ graph, utterance: "더 극적으로", model })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reasonCode).toBe("ambiguous_revision")
    expect(result.userMessage.length).toBeGreaterThan(0)
    // Operator/user channels stay separate (F-PS-002 acceptance criterion).
    expect(result.operatorMessage).not.toBe(result.userMessage)
  })

  it("F-PS-005 · a decline response for 배경 음악을 추가해줘 surfaces out_of_scope — previously unreachable", async () => {
    const graph = baseGraph()
    const model = createJsonStreamModel([
      {
        kind: "decline",
        reasonCode: "out_of_scope",
        userMessage: "지금 버전에서는 사운드를 추가할 수 없어요. 카메라나 배우 동작을 바꿔볼까요?",
      },
    ])
    const result = await reviseScene({ graph, utterance: "배경 음악을 추가해줘", model })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reasonCode).toBe("out_of_scope")
    expect(result.userMessage.length).toBeGreaterThan(0)
  })

  it("F-PS-005 · a decline response for a backflip request surfaces unsupported_action", async () => {
    const graph = baseGraph()
    const model = createJsonStreamModel([
      {
        kind: "decline",
        reasonCode: "unsupported_action",
        userMessage: "공중제비는 아직 지원하지 않아요. 가만히 있기, 걷기, 바라보기, 가리키기, 앉기 중에서 골라보시겠어요?",
      },
    ])
    const result = await reviseScene({ graph, utterance: "배우가 공중제비를 돌게 해줘", model })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reasonCode).toBe("unsupported_action")
    expect(result.userMessage.length).toBeGreaterThan(0)
  })

  it("F-PS-005 · a decline never has a version-producing side effect — the input graph is untouched", async () => {
    const graph = baseGraph()
    const before = JSON.parse(JSON.stringify(graph))
    const model = createJsonStreamModel([
      { kind: "decline", reasonCode: "out_of_scope", userMessage: "사운드는 지원하지 않아요." },
    ])
    const result = await reviseScene({ graph, utterance: "배경 음악을 추가해줘", model })

    expect(result.ok).toBe(false)
    // No `graph`/`appliedOps`/`clampReports` on a decline — nothing for a
    // caller to mistake for a version to persist.
    expect(result).not.toHaveProperty("graph")
    expect(result).not.toHaveProperty("appliedOps")
    expect(result).not.toHaveProperty("clampReports")
    expect(graph).toEqual(before)
  })

  it("F-PS-005 · prefers the model's own userMessage for a decline when it is usable", async () => {
    const graph = baseGraph()
    const specific = "지금 버전에서는 배경 음악을 추가할 수 없어요. 카메라를 조금 더 가까이 해볼까요?"
    const model = createJsonStreamModel([
      { kind: "decline", reasonCode: "out_of_scope", userMessage: specific },
    ])
    const result = await reviseScene({ graph, utterance: "배경 음악을 추가해줘", model })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.userMessage).toBe(specific)
  })

  it("F-PS-005 · falls back to the canned Korean message when the model's decline userMessage is whitespace-only", async () => {
    const graph = baseGraph()
    const model = createJsonStreamModel([
      { kind: "decline", reasonCode: "out_of_scope", userMessage: "   " },
    ])
    const result = await reviseScene({ graph, utterance: "배경 음악을 추가해줘", model })

    expect(result.ok).toBe(false)
    if (result.ok) return
    // The canned `reason-codes.ts` message for out_of_scope, not the
    // whitespace the model produced.
    expect(result.userMessage.trim().length).toBeGreaterThan(0)
    expect(result.userMessage).toContain("지원하지 않는 요청")
  })

  it("F-PS-005 · a malformed decline (empty userMessage string) is rejected by the schema, not silently accepted", async () => {
    const graph = baseGraph()
    const model = createJsonStreamModel([
      { kind: "decline", reasonCode: "out_of_scope", userMessage: "" },
    ])
    const result = await reviseScene({ graph, utterance: "배경 음악을 추가해줘", model })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reasonCode).toBe("structured_output_failed")
  })
})
