import { describe, expect, it } from "vitest"
import { validate, type SceneDraft } from "@previz/scene-graph"
import { planScene } from "../src/plan-scene"
import { PLAN_SCENE_SYSTEM_PROMPT } from "../src/prompts"
import { createToolCallModel } from "./support/mock-model"

/**
 * `plan_scene` used to drive the model with `Output.object({ schema:
 * SceneDraftSchema })` (structured output / JSON response format). That path
 * measured 0/10 against real models — two different providers emitted field
 * names not even in the schema (`duration` instead of `durationSec`), proof
 * the JSON-schema constraint was never enforced through this stack. It is
 * now tool calling: the model calls `emit_scene_draft` with the draft as
 * tool-call arguments, mirroring `reviseSceneAgentic` (`revise-agent.ts` +
 * `session.ts`), which measures 7/7 against the same models. Every test here
 * drives a scripted `createToolCallModel` instead of `createJsonStreamModel`.
 *
 * ## No fenced-JSON test here anymore, and why
 *
 * The previous version of this file had a regression test for the
 * markdown-code-fence bug (`extractJsonMiddleware()`, `src/model.ts`): a
 * model wrapping its structured-output JSON in ` ```json … ``` ` broke the
 * response-format parser's plain `JSON.parse`. Under tool calling that bug
 * class cannot occur — a tool call's arguments arrive as a distinct
 * structured field the provider fills in directly, never as free text the
 * model could wrap in a fence (`revise-agent.test.ts`'s header makes the
 * same argument for `reviseSceneAgentic`, checked against the installed
 * `extractJsonMiddleware` implementation, which only transforms `type ===
 * "text"` stream parts). A model that responds with fenced text instead of
 * calling `emit_scene_draft` now falls into the plain "no usable draft"
 * path — see "빈 응답/텍스트만 반환 — repair 1회 후에도 실패하면 중단" below,
 * which subsumes it: the fence content is irrelevant, only whether the tool
 * was called matters. A test asserting "fencing doesn't break tool-call
 * args" would be true by construction and guard nothing, so per the task
 * instructions it's omitted rather than added as a vacuous test.
 *
 * Also removed: the old "structured output이 파싱조차 안 되면 repair 없이
 * 즉시 structured_output_failed" test. That asserted the exact bug fixed
 * below (§3 requirement 2) — a first attempt with no usable draft got zero
 * retries. It's superseded by "빈 응답이 예외가 아니라..." and the dedicated
 * bug-regression test, both of which now assert a repair pass *does* happen.
 */

function baseDraft(overrides: Partial<SceneDraft> = {}): SceneDraft {
  return {
    meta: { title: "테스트 장면", mood: "차분함" },
    environment: { preset: "exterior" },
    actors: [
      { name: "여자", groundPosition: [-1, -2] },
      { name: "남자", groundPosition: [1, 2] },
    ],
    props: [],
    shots: [
      {
        durationSec: 6,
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
    ...overrides,
  }
}

/** A draft whose camera subject is a ground point far enough out that resolveCamera's "wide" offset pushes |z| past the I-12 bound (20m) — clamp() does not touch coordinates, so this reaches validate() as a real, repairable failure. */
function draftWithOutOfBoundsCamera(): SceneDraft {
  return baseDraft({
    shots: [
      {
        durationSec: 6,
        camera: {
          framing: "wide",
          move: "static",
          subject: { kind: "point", at: [19, 19] },
        },
        beats: [
          { actorRef: 0, action: "idle", params: { action: "idle" }, order: 0 },
          { actorRef: 1, action: "idle", params: { action: "idle" }, order: 0 },
        ],
      },
    ],
  })
}

/** A draft whose beat references an actor index that doesn't exist — fails inside `materialize()` before `validate()` ever runs (a `dangling_reference`, no `issues[]`). */
function draftWithDanglingActorRef(): SceneDraft {
  return baseDraft({
    shots: [
      {
        durationSec: 6,
        camera: { framing: "medium", move: "static", subject: { kind: "actor", ref: 0 } },
        beats: [{ actorRef: 5, action: "idle", params: { action: "idle" }, order: 0 }],
      },
    ],
  })
}

/** One scripted model turn: a single `emit_scene_draft` tool call with `draft` as its input. */
function draftCallStep(draft: SceneDraft) {
  return { kind: "tool-calls" as const, calls: [{ toolName: "emit_scene_draft", input: draft }] }
}

/** One scripted model turn that never calls the tool — plain text, standing in for an empty completion, prose, or (formerly) fenced JSON. Any of these read the same way to `requestDraft`: no usable draft. */
function noToolCallStep(text = "") {
  return { kind: "text" as const, text }
}

describe("planScene", () => {
  /**
   * Found by the real-model gate run (P-04): the model called
   * `emit_scene_draft` without a `props` field and `materialize()` died with
   *
   *     TypeError: Cannot read properties of undefined (reading 'map')
   *         at materializeProps ../scene-graph/src/materialize.ts:336
   *
   * `SceneDraftSchema` declares `props: z.array(...).default([])`, so a
   * zod-*parsed* draft always carries `props`. But the AI SDK hands a tool's
   * `execute` the raw validated input, **not** the schema's transformed
   * output, so `.default()` never runs and the field stays `undefined`. Every
   * defaulted array in the draft schema (`props`, and each shot's `beats`)
   * has the same exposure.
   *
   * A thrown TypeError is the one outcome `01-scene-graph.md` §6 rules out:
   * the caller gets an exception instead of a reason code and a Korean
   * sentence. `requestDraft` now parses the tool input through
   * `SceneDraftSchema` before storing it, so defaults are applied exactly as
   * the contract promises.
   */
  it("F-PS-002 · 기본값이 있는 배열 필드를 생략한 tool 입력도 성공한다 (P-04 회귀)", async () => {
    const { props: _omitted, ...draftWithoutProps } = baseDraft()
    const model = createToolCallModel([
      {
        kind: "tool-calls",
        calls: [{ toolName: "emit_scene_draft", input: draftWithoutProps }],
      },
      { kind: "text", text: "done" },
    ])

    const result = await planScene({ prompt: "소품 없는 장면", graphId: "g-noprops", model })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.graph.props).toEqual([])
  })

  it("F-PS-002 · 스크립트된 emit_scene_draft 호출이 유효한 SceneGraph를 만든다", async () => {
    const model = createToolCallModel([draftCallStep(baseDraft())])
    const result = await planScene({ prompt: "비 오는 골목", graphId: "graph-1", model })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(validate(result.graph).valid).toBe(true)
    expect(result.repaired).toBe(false)
    expect(result.graph.meta.sourcePrompt).toBe("비 오는 골목")
    // One model turn: the first attempt's single tool-call step.
    expect(model.doStreamCalls).toHaveLength(1)
  })

  it("F-PS-002 · materialize()에서 실패한 첫 draft는 정확히 한 번 repair되어 성공한다", async () => {
    const model = createToolCallModel([
      draftCallStep(draftWithOutOfBoundsCamera()),
      draftCallStep(baseDraft()),
    ])
    const result = await planScene({ prompt: "테스트", graphId: "graph-1", model })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(validate(result.graph).valid).toBe(true)
    expect(result.repaired).toBe(true)
    // Exactly two model turns: the original attempt + one repair pass, never more (§3).
    expect(model.doStreamCalls).toHaveLength(2)
  })

  /**
   * The bug fixed by this task (§3 requirement 2): `planScene` used to
   * `return` immediately when the *first* attempt produced no usable draft
   * at all, skipping the repair pass — repair only ran when parsing
   * succeeded and `materialize()` failed. A completely unusable first
   * attempt (no tool call at all) got zero retries.
   *
   * Before the fix, this test failed: the old code returned after
   * `model.doStreamCalls` had length 1 (`structured_output_failed`, no
   * repair attempted), so `result.ok` was `false` here where this test
   * expects `true` — see the report for the captured failing output.
   */
  it("F-PS-002 · 첫 시도가 draft를 전혀 만들지 못해도 repair 1회는 시도된다 (§3 요구사항 2 버그 회귀)", async () => {
    const model = createToolCallModel([noToolCallStep("음... 생각 중이에요"), draftCallStep(baseDraft())])
    const result = await planScene({ prompt: "비 오는 골목", graphId: "graph-1", model })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.repaired).toBe(true)
    expect(validate(result.graph).valid).toBe(true)
    // The repair turn's messages restate the prompt — no previous draft exists to echo back.
    const repairCall = model.doStreamCalls[1]
    const messages = JSON.stringify(repairCall?.prompt)
    expect(messages).toContain("did not produce a usable SceneDraft")
    expect(model.doStreamCalls).toHaveLength(2)
  })

  it("F-PS-002 · 빈 응답이 예외가 아니라 (repair 1회 후) structured_output_failed로 끝난다", async () => {
    // Neither the first attempt nor the one repair pass (§3) ever calls the tool.
    const model = createToolCallModel([noToolCallStep(""), noToolCallStep("")])

    const result = await planScene({ prompt: "빈 응답 테스트", graphId: "g1", model })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reasonCode).toBe("structured_output_failed")
    expect(result.userMessage.length).toBeGreaterThan(0)
    // The repair pass still happened — this is not a zero-retry short circuit.
    expect(model.doStreamCalls).toHaveLength(2)
  })

  it("F-PS-002 · 두 번 연속 materialize 실패는 3차 시도 없이 reason code로 중단한다", async () => {
    const model = createToolCallModel([
      draftCallStep(draftWithOutOfBoundsCamera()),
      draftCallStep(draftWithOutOfBoundsCamera()),
    ])
    const result = await planScene({ prompt: "테스트", graphId: "graph-1", model })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reasonCode).toBe("validation_failed")
    expect(result.issues && result.issues.length).toBeGreaterThan(0)
    expect(result.userMessage.length).toBeGreaterThan(0)
    // No third attempt.
    expect(model.doStreamCalls).toHaveLength(2)
  })

  it("§3 · repair 프롬프트는 사람 말 요약이 아니라 raw ValidationIssue[]를 그대로 되먹인다", async () => {
    const model = createToolCallModel([
      draftCallStep(draftWithOutOfBoundsCamera()),
      draftCallStep(baseDraft()),
    ])
    await planScene({ prompt: "테스트", graphId: "graph-1", model })

    const repairCall = model.doStreamCalls[1]
    expect(repairCall).toBeDefined()
    const messages = JSON.stringify(repairCall?.prompt)
    // The raw ValidationIssue shape (invariant/path/message), not a prose paraphrase.
    expect(messages).toContain("I-12")
    expect(messages).toContain("invariant")
    expect(messages).toContain("Fix your previous draft")
  })

  it("F-PS-002 인수 조건 · dangling reference에서도 repair 1회를 시도하고, 고쳐지면 성공한다", async () => {
    const model = createToolCallModel([
      draftCallStep(draftWithDanglingActorRef()),
      draftCallStep(baseDraft()),
    ])
    const result = await planScene({ prompt: "테스트", graphId: "graph-1", model })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.repaired).toBe(true)
    expect(model.doStreamCalls).toHaveLength(2)
  })

  it("F-PS-002 인수 조건 · invalid graph는 런타임에 전달되지 않는다 — a failed plan never returns a `graph` field", async () => {
    const model = createToolCallModel([
      draftCallStep(draftWithOutOfBoundsCamera()),
      draftCallStep(draftWithOutOfBoundsCamera()),
    ])
    const result = await planScene({ prompt: "테스트", graphId: "graph-1", model })

    expect(result.ok).toBe(false)
    expect("graph" in result).toBe(false)
  })

  it("D-08 / P-09 · 상한 초과는 clamp()가 축소하고 ClampReport로 설명한다 (조용한 축소 금지)", async () => {
    const draft = baseDraft({
      actors: [
        { name: "친구1", groundPosition: [0, 0] },
        { name: "친구2", groundPosition: [1, 0] },
        { name: "친구3", groundPosition: [2, 0] },
        { name: "친구4", groundPosition: [3, 0] },
      ],
      shots: [
        {
          durationSec: 30,
          camera: { framing: "medium", move: "static", subject: { kind: "actor", ref: 0 } },
          beats: [
            { actorRef: 0, action: "idle", params: { action: "idle" }, order: 0 },
            { actorRef: 1, action: "idle", params: { action: "idle" }, order: 0 },
            { actorRef: 2, action: "idle", params: { action: "idle" }, order: 0 },
            { actorRef: 3, action: "idle", params: { action: "idle" }, order: 0 },
          ],
        },
      ],
    })
    const model = createToolCallModel([draftCallStep(draft)])
    const result = await planScene({ prompt: "공원에서 네 명의 친구가...", graphId: "graph-1", model })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.graph.actors).toHaveLength(2)
    expect(result.graph.meta.totalDurationSec).toBeLessThanOrEqual(15)
    const rules = result.clampReports.map((r) => r.rule)
    expect(rules).toContain("actors_dropped")
    expect(rules).toContain("duration_scaled")
    for (const report of result.clampReports) {
      expect(report.humanMessage.length).toBeGreaterThan(0)
    }
  })

  it("D-07 · English input works the same as Korean input", async () => {
    const draft = baseDraft({
      meta: { title: "Bus stop", mood: "quiet" },
      actors: [
        { name: "A woman", groundPosition: [-2, 0] },
        { name: "A man", groundPosition: [2, 0] },
      ],
    })
    const model = createToolCallModel([draftCallStep(draft)])
    const result = await planScene({
      prompt: "A woman waits at a bus stop at night. A man walks past without looking. 10 seconds.",
      graphId: "graph-1",
      model,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(validate(result.graph).valid).toBe(true)
    expect(result.graph.meta.sourcePrompt).toContain("bus stop")
  })
})

describe("planScene · prompt caching (mirrors revise-agent.test.ts)", () => {
  it("F-PS-002 · graphId는 모델 프롬프트에 섞이지 않는다 — 캐시 가능한 프리픽스 유지", async () => {
    const model = createToolCallModel([draftCallStep(baseDraft())])
    await planScene({ prompt: "비 오는 골목", graphId: "graph-should-not-leak-into-prompt", model })

    const firstCall = model.doStreamCalls[0]
    expect(firstCall).toBeDefined()
    const serialized = JSON.stringify(firstCall?.prompt ?? [])
    expect(serialized).not.toContain("graph-should-not-leak-into-prompt")
    expect(serialized).toContain("비 오는 골목")
  })

  it("F-PS-002 · 시스템 프롬프트에 요청별 데이터가 섞이지 않는다", () => {
    // A single request-specific token here would break the prefix for every
    // other request in the deployment. `graphId`s look like `graph-<n>` or
    // `model-test-P-01` in this codebase — neither pattern should appear.
    expect(PLAN_SCENE_SYSTEM_PROMPT).not.toMatch(/\bgraph-[\w-]+/)
    expect(PLAN_SCENE_SYSTEM_PROMPT).toContain("emit_scene_draft")
  })
})
