/**
 * The agentic revision loop (`revise-agent.ts` + `session.ts`).
 *
 * Every test here drives a scripted mock model, so what is under test is the
 * *loop* — state threading between tools, retry after a rejected batch,
 * decline handling, and the no-silent-no-op rule — not the model's judgement.
 * Real-model behavior belongs in `tests-model/` (D-10's two layers).
 *
 * The property that motivated this module is asserted first: the scene is
 * never in the prompt. That is what makes the system-prompt + tool-definition
 * prefix identical on every turn, and therefore cacheable.
 *
 * ## No fenced-JSON test here, on purpose
 *
 * `plan-scene.test.ts` and `revise-scene.test.ts` each got a regression test
 * for the markdown-code-fence bug fixed in `src/model.ts`
 * (`extractJsonMiddleware()` — see that file's header). This module
 * deliberately does not get one: checked against the installed SDK
 * (`ai@7.0.55`'s `extractJsonMiddleware` implementation), the middleware's
 * `wrapGenerate`/`wrapStream` only transform stream parts of `type ===
 * "text"` — `tool-call` parts (and their `input`) pass through untouched
 * either way. `reviseSceneAgentic`'s tools (`read_graph`/`apply_ops`/
 * `decline`, `session.ts`) are driven entirely through native tool-calling,
 * whose arguments arrive as a distinct structured field the provider fills
 * in directly — not as free text the model could wrap in a fence — so there
 * is no code path here for the fence bug to reach. A test asserting
 * "fencing doesn't break tool-call args" would be true by construction and
 * would not guard against anything; per the task instructions it is omitted
 * rather than added as a vacuous test.
 */

import { describe, expect, it } from "vitest"
import { alleyEncounter } from "@previz/scene-graph/fixtures"
import { describeShotFraming, type SceneGraph } from "@previz/scene-graph"

import { reviseSceneAgentic } from "../src/revise-agent"
import { createSceneSession } from "../src/session"
import { REVISE_AGENT_SYSTEM_PROMPT } from "../src/prompts"
import { createToolCallModel } from "./support/mock-model"

function base(): SceneGraph {
  return structuredClone(alleyEncounter)
}

describe("revise agent · prompt caching (F-PS-005)", () => {
  it("F-PS-005 · 그래프가 프롬프트에 실리지 않는다 — 안정 프리픽스가 캐시 가능해야 한다", async () => {
    const graph = base()
    const model = createToolCallModel([
      { kind: "tool-calls", calls: [{ toolName: "read_graph", input: {} }] },
      {
        kind: "tool-calls",
        calls: [
          {
            toolName: "apply_ops",
            input: {
              ops: [
                { op: "set_camera_framing", shotId: "shot_1", framing: "close" },
              ],
            },
          },
        ],
      },
      { kind: "text", text: "첫 번째 샷을 클로즈업으로 바꿨어요." },
    ])

    await reviseSceneAgentic({ graph, utterance: "첫 샷 더 가까이", model })

    // The first call the model ever sees must not contain the scene. If it
    // did, the cacheable prefix would change on every turn and the entire
    // read_graph design would be pointless.
    const firstCall = model.doStreamCalls[0]
    expect(firstCall).toBeDefined()
    const serialized = JSON.stringify(firstCall?.prompt ?? [])
    expect(serialized).not.toContain("actor_a")
    expect(serialized).not.toContain("sourcePrompt")
    expect(serialized).toContain("첫 샷 더 가까이")
  })

  it("F-PS-005 · 시스템 프롬프트에 요청별 데이터가 섞이지 않는다", () => {
    // A single request-specific token here would break the prefix for every
    // other request in the deployment. Matched as *ids* (`shot_1`,
    // `actor_a`), not as bare prefixes — op names like `set_shot_duration`
    // legitimately contain "shot_" and are part of the stable vocabulary.
    expect(REVISE_AGENT_SYSTEM_PROMPT).not.toMatch(/\bshot_\d/)
    expect(REVISE_AGENT_SYSTEM_PROMPT).not.toMatch(/\bactor_[a-z]\b/)
    expect(REVISE_AGENT_SYSTEM_PROMPT).toContain("read_graph")
  })

  it("F-PS-005 · 캐시 토큰 수치를 그대로 노출한다", async () => {
    const graph = base()
    const model = createToolCallModel(
      [
        { kind: "tool-calls", calls: [{ toolName: "read_graph", input: {} }] },
        {
          kind: "tool-calls",
          calls: [
            {
              toolName: "apply_ops",
              input: {
                ops: [{ op: "set_camera_framing", shotId: "shot_1", framing: "close" }],
              },
            },
          ],
        },
        { kind: "text", text: "완료" },
      ],
      { cacheRead: 40, cacheWrite: 5 }
    )

    const result = await reviseSceneAgentic({ graph, utterance: "가까이", model })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    // 3 steps × 40 cached input tokens each.
    expect(result.usage.cacheReadTokens).toBe(120)
    expect(result.usage.stepCount).toBe(3)
  })
})

describe("revise agent · loop behavior (F-PS-005)", () => {
  it("F-PS-005 · read_graph → apply_ops → 종료가 그래프를 실제로 바꾼다", async () => {
    const graph = base()
    const model = createToolCallModel([
      { kind: "tool-calls", calls: [{ toolName: "read_graph", input: {} }] },
      {
        kind: "tool-calls",
        calls: [
          {
            toolName: "apply_ops",
            input: {
              ops: [{ op: "set_camera_framing", shotId: "shot_1", framing: "close" }],
            },
          },
        ],
      },
      { kind: "text", text: "첫 번째 샷을 클로즈업으로 바꿨어요." },
    ])

    const result = await reviseSceneAgentic({ graph, utterance: "첫 샷 클로즈업", model })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.graph.shots[0]?.camera.framing).toBe("close")
    expect(result.appliedOps).toHaveLength(1)
    expect(result.steps.appliedBatchCount).toBe(1)
    expect(result.message).toContain("클로즈업")
    // The input graph is never mutated.
    expect(graph.shots[0]?.camera.framing).toBe(alleyEncounter.shots[0]?.camera.framing)
  })

  it("F-PS-005 · 거부된 배치를 모델이 보고 다시 시도할 수 있다 — 단발 호출로는 불가능한 동작", async () => {
    const graph = base()
    const model = createToolCallModel([
      { kind: "tool-calls", calls: [{ toolName: "read_graph", input: {} }] },
      {
        kind: "tool-calls",
        calls: [
          {
            toolName: "apply_ops",
            // Dangling shot id — applyPatch rejects the whole batch.
            input: {
              ops: [{ op: "set_camera_framing", shotId: "shot_없음", framing: "close" }],
            },
          },
        ],
      },
      {
        kind: "tool-calls",
        calls: [
          {
            toolName: "apply_ops",
            input: {
              ops: [{ op: "set_camera_framing", shotId: "shot_1", framing: "close" }],
            },
          },
        ],
      },
      { kind: "text", text: "샷 id를 고쳐 다시 적용했어요." },
    ])

    const result = await reviseSceneAgentic({ graph, utterance: "첫 샷 클로즈업", model })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.steps.rejectedBatchCount).toBe(1)
    expect(result.steps.appliedBatchCount).toBe(1)
    expect(result.graph.shots[0]?.camera.framing).toBe("close")
  })

  it("F-PS-005 · decline 툴이 reason code와 한국어 문구로 실패를 만든다", async () => {
    const graph = base()
    const model = createToolCallModel([
      { kind: "tool-calls", calls: [{ toolName: "read_graph", input: {} }] },
      {
        kind: "tool-calls",
        calls: [
          {
            toolName: "decline",
            input: {
              reasonCode: "out_of_scope",
              userMessage: "사운드를 추가하는 기능은 아직 없어요.",
            },
          },
        ],
      },
      { kind: "text", text: "" },
    ])

    const result = await reviseSceneAgentic({
      graph,
      utterance: "배경 음악을 추가해줘",
      model,
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reasonCode).toBe("out_of_scope")
    expect(result.userMessage).toContain("사운드")
  })

  it("F-PS-005 · 아무것도 적용하지 않고 끝나면 조용한 no-op이 아니라 실패로 보고한다", async () => {
    const graph = base()
    const model = createToolCallModel([
      { kind: "tool-calls", calls: [{ toolName: "read_graph", input: {} }] },
      { kind: "text", text: "음... 잘 모르겠어요." },
    ])

    const result = await reviseSceneAgentic({ graph, utterance: "뭔가 해줘", model })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reasonCode).toBe("ambiguous_revision")
  })
})

describe("scene session · tool state (F-PS-005)", () => {
  it("F-PS-005 · apply_ops 이후 read_graph가 바뀐 그래프를 돌려준다", async () => {
    const session = createSceneSession(base())

    const before = await session.tools.read_graph.execute?.(
      { detail: "summary" },
      { toolCallId: "1", messages: [] } as never
    )
    expect(before).toMatchObject({ detail: "summary" })

    await session.tools.apply_ops.execute?.(
      { ops: [{ op: "set_camera_framing", shotId: "shot_1", framing: "close" }] },
      { toolCallId: "2", messages: [] } as never
    )

    const after = (await session.tools.read_graph.execute?.(
      { detail: "full" },
      { toolCallId: "3", messages: [] } as never
    )) as { detail: "full"; graph: SceneGraph }

    expect(after.graph.shots[0]?.camera.framing).toBe("close")
    expect(session.getResult().appliedBatchCount).toBe(1)
  })

  it("F-PS-005 · apply_ops 실패는 상태를 바꾸지 않고 이유를 돌려준다", async () => {
    const session = createSceneSession(base())
    const result = await session.tools.apply_ops.execute?.(
      { ops: [{ op: "set_camera_framing", shotId: "없음", framing: "close" }] },
      { toolCallId: "1", messages: [] } as never
    )

    expect(result).toMatchObject({ ok: false })
    const state = session.getResult()
    expect(state.appliedBatchCount).toBe(0)
    expect(state.rejectedBatchCount).toBe(1)
    expect(state.graph.shots[0]?.camera.framing).toBe(
      alleyEncounter.shots[0]?.camera.framing
    )
  })

  it("F-PS-005 · apply_ops 성공은 프레이밍 결과를 함께 돌려준다 — 모델이 자기 편집을 본다", async () => {
    const session = createSceneSession(base())
    const result = (await session.tools.apply_ops.execute?.(
      { ops: [{ op: "nudge_camera", shotId: "shot_1", axis: "in", meters: 4 }] },
      { toolCallId: "1", messages: [] } as never
    )) as { ok: true; framing: { shots: { shotId: string; start: { fit: string } }[] } }

    expect(result.ok).toBe(true)
    const shot1 = result.framing.shots.find((s) => s.shotId === "shot_1")
    expect(shot1).toBeDefined()
    // Measured: `alley-encounter`'s shot_1 is a `wide` at 6m — the subject
    // fills 24% of the frame (`small`). Pulling 4m closer takes it to 71%
    // (`tight`). The point is that the model learns this from the very tool
    // result that applied the edit, without a second call.
    expect(describeShotFraming(alleyEncounter, "shot_1").start.fit).toBe("small")
    expect(shot1?.start.fit).toBe("tight")
  })
})
