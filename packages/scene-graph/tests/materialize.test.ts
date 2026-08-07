import { describe, expect, it } from "vitest"
import type { SceneDraft } from "../src/draft"
import { materialize } from "../src/materialize"
import { validate } from "../src/validate"
import { resolveCamera } from "../src/camera"

const CALL_PARAMS = { id: "graph-1", sourcePrompt: "test prompt" }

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

describe("materialize", () => {
  it("F-PS-002 · materialize가 draft에서 유효한 그래프를 만든다", () => {
    const result = materialize(baseDraft(), CALL_PARAMS)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const validated = validate(result.graph)
    expect(validated.valid).toBe(true)
  })

  it("F-PS-002 · 동일 입력에 안정적인 범위·구조를 생성한다", () => {
    const draft = baseDraft()
    const a = materialize(draft, CALL_PARAMS)
    const b = materialize(draft, CALL_PARAMS)
    expect(a).toEqual(b)
  })

  it("01-scene-graph §0 · reduces actors > 2 down to 2, dropping the least-involved (fewest beats)", () => {
    const draft = baseDraft({
      actors: [
        { name: "무관심한사람", groundPosition: [0, 0] }, // 0 beats -> dropped
        { name: "주인공", groundPosition: [1, 0] },
        { name: "조연", groundPosition: [2, 0] },
      ],
      shots: [
        {
          durationSec: 6,
          camera: { framing: "medium", move: "static", subject: { kind: "actor", ref: 1 } },
          beats: [
            { actorRef: 1, action: "idle", params: { action: "idle" }, order: 0 },
            { actorRef: 1, action: "walk", params: { action: "walk", to: [3, 0] }, order: 1 },
            { actorRef: 2, action: "idle", params: { action: "idle" }, order: 0 },
          ],
        },
      ],
    })

    const result = materialize(draft, CALL_PARAMS)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.graph.actors).toHaveLength(2)
    expect(result.graph.actors.map((a) => a.name).sort()).toEqual(["조연", "주인공"].sort())
    const report = result.reports.find((r) => r.rule === "actors_dropped")
    expect(report).toBeDefined()
    expect(report?.humanMessage.length).toBeGreaterThan(0)
  })

  it("01-scene-graph §0 · repoints camera subjects/beat targets that pointed at a dropped actor", () => {
    const draft = baseDraft({
      actors: [
        { name: "들러리", groundPosition: [0, 0] }, // 0 beats -> dropped
        { name: "주인공", groundPosition: [1, 0] },
        { name: "조연", groundPosition: [2, 0] },
      ],
      shots: [
        {
          durationSec: 6,
          // Points at the actor that will be dropped.
          camera: { framing: "medium", move: "static", subject: { kind: "actor", ref: 0 } },
          beats: [
            { actorRef: 1, action: "idle", params: { action: "idle" }, order: 0 },
            { actorRef: 2, action: "idle", params: { action: "idle" }, order: 0 },
          ],
        },
      ],
    })

    const result = materialize(draft, CALL_PARAMS)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    // Must not dangle: subject must resolve to a surviving actor.
    const survivingIds = new Set(result.graph.actors.map((a) => a.id))
    const subject = result.graph.shots[0]?.camera.subject
    expect(subject?.kind).toBe("actor")
    if (subject?.kind === "actor") {
      expect(survivingIds.has(subject.ref)).toBe(true)
    }
  })

  it("02-representative-prompts P-09 · 배우 4명·30초 초과 프롬프트가 배우 2명·15초로 축소된다", () => {
    const draft = baseDraft({
      actors: [
        { name: "친구1", groundPosition: [0, 0] },
        { name: "친구2", groundPosition: [1, 0] },
        { name: "친구3", groundPosition: [2, 0] },
        { name: "친구4", groundPosition: [3, 0] },
      ],
      shots: [
        {
          durationSec: 20,
          camera: { framing: "wide", move: "static", subject: { kind: "actor", ref: 0 } },
          beats: [
            { actorRef: 0, action: "idle", params: { action: "idle" }, order: 0 },
            { actorRef: 1, action: "idle", params: { action: "idle" }, order: 0 },
          ],
        },
      ],
    })

    const result = materialize(draft, CALL_PARAMS)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.graph.actors).toHaveLength(2)
    expect(result.graph.meta.totalDurationSec).toBeLessThanOrEqual(15)
    expect(result.reports.some((r) => r.rule === "actors_dropped")).toBe(true)
    expect(result.reports.some((r) => r.rule === "duration_scaled")).toBe(true)
    const validated = validate(result.graph)
    expect(validated.valid).toBe(true)
  })

  it("04-agent §1 · assigns actor_a/actor_b ids, A/B labels, and distinct colorTags", () => {
    const result = materialize(baseDraft(), CALL_PARAMS)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.graph.actors.map((a) => a.id)).toEqual(["actor_a", "actor_b"])
    expect(result.graph.actors.map((a) => a.label)).toEqual(["A", "B"])
    const keys = result.graph.actors.map((a) => a.colorTag.key)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it("04-agent §1 · assigns prop_1..n ids and lifts [x, z] to [x, 0, z]", () => {
    const result = materialize(
      baseDraft({
        props: [
          { name: "가로등", kind: "cylinder", size: [0.15, 3, 0.15], groundPosition: [3, -1] },
          { name: "벤치", kind: "box", size: [1.5, 0.5, 0.5], groundPosition: [-2, 4] },
        ],
      }),
      CALL_PARAMS
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.graph.props.map((p) => p.id)).toEqual(["prop_1", "prop_2"])
    expect(result.graph.props[0]?.position).toEqual([3, 0, -1])
    expect(result.graph.props[1]?.position).toEqual([-2, 0, 4])
  })

  it("04-agent §1 · computes shot.index/startSec, meta.totalDurationSec, aspect 9:16, fps 24", () => {
    const result = materialize(
      baseDraft({
        shots: [
          {
            durationSec: 3,
            camera: { framing: "wide", move: "static", subject: { kind: "actor", ref: 0 } },
            beats: [],
          },
          {
            durationSec: 4,
            camera: { framing: "medium", move: "static", subject: { kind: "actor", ref: 1 } },
            beats: [],
          },
        ],
      }),
      CALL_PARAMS
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.graph.meta.aspect).toBe("9:16")
    expect(result.graph.meta.fps).toBe(24)
    expect(result.graph.meta.totalDurationSec).toBe(7)
    expect(result.graph.shots.map((s) => s.index)).toEqual([0, 1])
    expect(result.graph.shots.map((s) => s.startSec)).toEqual([0, 3])
  })

  it("I-7, I-8 · packs same-actor beat order into non-overlapping absolute timing inside the shot span", () => {
    const result = materialize(
      baseDraft({
        shots: [
          {
            durationSec: 6,
            camera: { framing: "medium", move: "static", subject: { kind: "actor", ref: 0 } },
            beats: [
              { actorRef: 0, action: "idle", params: { action: "idle" }, order: 1 },
              { actorRef: 0, action: "walk", params: { action: "walk", to: [0, 0] }, order: 0 },
              { actorRef: 1, action: "idle", params: { action: "idle" }, order: 0 },
            ],
          },
        ],
      }),
      CALL_PARAMS
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const validated = validate(result.graph)
    expect(validated.valid).toBe(true)

    const beats = result.graph.shots[0]?.beats ?? []
    const actorABeats = beats
      .filter((b) => b.actorId === "actor_a")
      .sort((x, y) => x.startSec - y.startSec)
    // order:0 (walk) must come before order:1 (idle) in absolute time.
    expect(actorABeats[0]?.action).toBe("walk")
    expect(actorABeats[1]?.action).toBe("idle")
    // Non-overlapping.
    const firstEnd = (actorABeats[0]?.startSec ?? 0) + (actorABeats[0]?.durationSec ?? 0)
    expect(actorABeats[1]?.startSec).toBeGreaterThanOrEqual(firstEnd - 1e-9)
    // Inside the shot span.
    const shot = result.graph.shots[0]
    for (const beat of beats) {
      expect(beat.startSec).toBeGreaterThanOrEqual(shot?.startSec ?? 0)
      expect(beat.startSec + beat.durationSec).toBeLessThanOrEqual(
        (shot?.startSec ?? 0) + (shot?.durationSec ?? 0) + 1e-9
      )
    }
  })

  it("04-agent §1 · shot.camera.start matches an independent resolveCamera call", () => {
    const result = materialize(baseDraft(), CALL_PARAMS)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const shot = result.graph.shots[0]
    expect(shot).toBeDefined()
    if (!shot) return
    const expected = resolveCamera(
      { framing: shot.camera.framing, move: shot.camera.move, subject: shot.camera.subject },
      result.graph,
      { startSec: shot.startSec, durationSec: shot.durationSec }
    )
    expect(shot.camera.start).toEqual(expected.start)
    expect(shot.camera.end).toEqual(expected.end)
  })

  it("F-PS-002 · invalid graph는 runtime에 전달되지 않는다", () => {
    const result = materialize(baseDraft(), CALL_PARAMS)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(validate(result.graph).valid).toBe(true)
  })

  it("F-PS-002 · 실패 원인을 사용자 메시지와 운영 reason code로 분리한다", () => {
    const draft = baseDraft({
      shots: [
        {
          durationSec: 6,
          camera: { framing: "medium", move: "static", subject: { kind: "actor", ref: "존재하지않음" } },
          beats: [],
        },
      ],
    })
    const result = materialize(draft, CALL_PARAMS)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reason).toBe("dangling_reference")
    expect(typeof result.message).toBe("string")
    expect(result.message.length).toBeGreaterThan(0)
  })

  it("01-scene-graph §3 · materialize does not mutate the input draft", () => {
    const draft = baseDraft()
    const snapshot = structuredClone(draft)
    materialize(draft, CALL_PARAMS)
    expect(draft).toEqual(snapshot)
  })

  it("01-scene-graph §2 · meta.title/mood pass through and sourcePrompt/id come from materialize's params, not the draft", () => {
    const result = materialize(baseDraft(), { id: "graph-xyz", sourcePrompt: "원본 프롬프트" })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.graph.id).toBe("graph-xyz")
    expect(result.graph.meta.sourcePrompt).toBe("원본 프롬프트")
    expect(result.graph.meta.title).toBe("테스트 장면")
    expect(result.graph.meta.mood).toBe("차분함")
  })
})
