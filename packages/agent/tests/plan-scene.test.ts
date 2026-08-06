import { describe, expect, it } from "vitest"
import { validate, type SceneDraft } from "@previz/scene-graph"
import { planScene } from "../src/plan-scene.js"
import { createJsonStreamModel } from "./support/mock-model.js"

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

describe("planScene", () => {
  it("F-PS-002 · materialize가 draft에서 유효한 그래프를 만든다 — a valid first draft needs no repair", async () => {
    const model = createJsonStreamModel([baseDraft()])
    const result = await planScene({ prompt: "비 오는 골목", graphId: "graph-1", model })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(validate(result.graph).valid).toBe(true)
    expect(result.repaired).toBe(false)
    expect(result.graph.meta.sourcePrompt).toBe("비 오는 골목")
    expect(model.doStreamCalls).toHaveLength(1)
  })

  it("F-PS-002 · 상태 전이 parsing → validating → repairing → ready: an invalid first draft is repaired exactly once and succeeds", async () => {
    const model = createJsonStreamModel([draftWithOutOfBoundsCamera(), baseDraft()])
    const result = await planScene({ prompt: "테스트", graphId: "graph-1", model })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(validate(result.graph).valid).toBe(true)
    expect(result.repaired).toBe(true)
    // Exactly two model calls: the original attempt + one repair pass, never more (§3).
    expect(model.doStreamCalls).toHaveLength(2)
  })

  it("§3 · repair 프롬프트는 사람 말 요약이 아니라 raw ValidationIssue[]를 그대로 되먹인다", async () => {
    const model = createJsonStreamModel([draftWithOutOfBoundsCamera(), baseDraft()])
    await planScene({ prompt: "테스트", graphId: "graph-1", model })

    const repairCall = model.doStreamCalls[1]
    expect(repairCall).toBeDefined()
    const messages = JSON.stringify(repairCall?.prompt)
    // The raw ValidationIssue shape (invariant/path/message), not a prose paraphrase.
    expect(messages).toContain("I-12")
    expect(messages).toContain("invariant")
    expect(messages).toContain("Fix your previous draft")
  })

  it("§3 · repair 1회도 실패하면 3차 시도 없이 중단하고 reason code를 낸다", async () => {
    const model = createJsonStreamModel([
      draftWithOutOfBoundsCamera(),
      draftWithOutOfBoundsCamera(),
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

  it("F-PS-002 인수 조건 · dangling reference에서도 repair 1회를 시도하고, 고쳐지면 성공한다", async () => {
    const model = createJsonStreamModel([draftWithDanglingActorRef(), baseDraft()])
    const result = await planScene({ prompt: "테스트", graphId: "graph-1", model })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.repaired).toBe(true)
    expect(model.doStreamCalls).toHaveLength(2)
  })

  it("F-PS-002 인수 조건 · invalid graph는 런타임에 전달되지 않는다 — a failed plan never returns a `graph` field", async () => {
    const model = createJsonStreamModel([
      draftWithOutOfBoundsCamera(),
      draftWithOutOfBoundsCamera(),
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
    const model = createJsonStreamModel([draft])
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

  it("F-PS-002 · structured output이 파싱조차 안 되면 repair 없이 즉시 structured_output_failed", async () => {
    const model = createJsonStreamModel([{ rawText: "not json at all" }])
    const result = await planScene({ prompt: "테스트", graphId: "graph-1", model })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reasonCode).toBe("structured_output_failed")
    expect(model.doStreamCalls).toHaveLength(1)
  })

  it("D-07 · English input works the same as Korean input", async () => {
    const draft = baseDraft({
      meta: { title: "Bus stop", mood: "quiet" },
      actors: [
        { name: "A woman", groundPosition: [-2, 0] },
        { name: "A man", groundPosition: [2, 0] },
      ],
    })
    const model = createJsonStreamModel([draft])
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
