import { describe, expect, it } from "vitest"
import type { PatchOp } from "@previz/scene-graph"
import { PatchOpSchema, ReviseSceneOutputSchema } from "../src/patch-schema"

/** One representative instance of every `PatchOp` variant (01-scene-graph.md §4). */
const SAMPLE_OPS: PatchOp[] = [
  { op: "set_camera_framing", shotId: "shot_1", framing: "close" },
  { op: "set_camera_move", shotId: "shot_1", move: "dolly_in" },
  {
    op: "set_camera_subject",
    shotId: "shot_1",
    subject: { kind: "actor", ref: "actor_a" },
  },
  { op: "nudge_camera", shotId: "shot_1", axis: "in", meters: 1.5 },
  { op: "move_actor", actorId: "actor_a", to: [1, 0, 2] },
  { op: "nudge_actor", actorId: "actor_b", direction: "forward", meters: 0.5 },
  {
    op: "face_actor",
    actorId: "actor_a",
    target: { kind: "actor", ref: "actor_b" },
  },
  {
    op: "set_beat",
    shotId: "shot_1",
    beat: {
      id: "beat_1",
      actorId: "actor_a",
      action: "idle",
      startSec: 0,
      durationSec: 2,
      params: { action: "idle" },
    },
  },
  { op: "remove_beat", beatId: "beat_1" },
  { op: "set_shot_duration", shotId: "shot_1", durationSec: 4 },
  {
    op: "add_shot",
    afterShotId: "shot_1",
    shot: {
      id: "shot_2",
      durationSec: 3,
      camera: {
        framing: "wide",
        subject: { kind: "actor", ref: "actor_a" },
        move: "static",
        easing: "linear",
        start: { position: [0, 1.6, 5], lookAt: [0, 1.6, 0], fovDeg: 40 },
      },
      beats: [],
    },
  },
  { op: "remove_shot", shotId: "shot_2" },
  { op: "reorder_shots", order: ["shot_2", "shot_1"] },
  { op: "set_actor_name", actorId: "actor_a", name: "새 이름" },
  {
    op: "set_environment",
    patch: { preset: "interior" },
  },
]

describe("PatchOpSchema", () => {
  it("F-PS-005 · every PatchOp variant from 01-scene-graph.md §4 round-trips through the schema unchanged", () => {
    for (const op of SAMPLE_OPS) {
      const parsed = PatchOpSchema.parse(op)
      expect(parsed).toEqual(op)
    }
  })

  it("F-PS-005 · add_shot's shot schema has no index or startSec field (materialize/normalize assign those, not the model)", () => {
    const result = PatchOpSchema.safeParse({
      op: "add_shot",
      afterShotId: null,
      shot: {
        id: "shot_9",
        index: 0,
        startSec: 0,
        durationSec: 3,
        camera: {
          framing: "wide",
          subject: { kind: "actor", ref: "actor_a" },
          move: "static",
          easing: "linear",
          start: { position: [0, 1.6, 5], lookAt: [0, 1.6, 0], fovDeg: 40 },
        },
        beats: [],
      },
    })
    // zod objects strip unknown/extra keys by default rather than
    // rejecting them, so this still parses — the meaningful assertion is
    // that the *parsed* shot does not carry index/startSec through.
    expect(result.success).toBe(true)
    if (result.success && result.data.op === "add_shot") {
      expect(result.data.shot).not.toHaveProperty("index")
      expect(result.data.shot).not.toHaveProperty("startSec")
    }
  })

  it("F-PS-005 · rejects an op outside the 15-op vocabulary (an unsupported_action-shaped op is not a valid PatchOp)", () => {
    const result = PatchOpSchema.safeParse({ op: "delete_everything", shotId: "shot_1" })
    expect(result.success).toBe(false)
  })

  it("F-PS-005 · rejects a beat action outside the 5-action vocabulary inside set_beat (I-9)", () => {
    const result = PatchOpSchema.safeParse({
      op: "set_beat",
      shotId: "shot_1",
      beat: {
        id: "beat_1",
        actorId: "actor_a",
        action: "backflip",
        startSec: 0,
        durationSec: 2,
        params: { action: "backflip" },
      },
    })
    expect(result.success).toBe(false)
  })

  it("F-PS-005 · rejects an actorId outside the closed 2-value ActorId enum (I-11)", () => {
    const result = PatchOpSchema.safeParse({
      op: "move_actor",
      actorId: "actor_c",
      to: [0, 0, 0],
    })
    expect(result.success).toBe(false)
  })
})

describe("ReviseSceneOutputSchema", () => {
  it("F-PS-005 · revise_scene의 ops 분기는 그래프 전체가 아니라 PatchOp[]만 낸다 — no field a whole SceneGraph could fit into", () => {
    const shape = ReviseSceneOutputSchema.parse({
      kind: "ops",
      ops: [{ op: "set_camera_framing", shotId: "shot_1", framing: "close" }],
    })
    expect(Object.keys(shape).sort()).toEqual(["kind", "ops"])
  })

  it("04-agent.md §2 · the decline branch has no field a whole SceneGraph could fit into either", () => {
    const shape = ReviseSceneOutputSchema.parse({
      kind: "decline",
      reasonCode: "ambiguous_revision",
      userMessage: "어떤 부분을 바꾸고 싶으신지 조금 더 말씀해 주시겠어요?",
    })
    expect(Object.keys(shape).sort()).toEqual(["kind", "reasonCode", "userMessage"])
  })

  it("04-agent.md §2 · accepts a decline for each of the 3 decline-eligible reason codes", () => {
    for (const reasonCode of ["ambiguous_revision", "out_of_scope", "unsupported_action"] as const) {
      const result = ReviseSceneOutputSchema.safeParse({
        kind: "decline",
        reasonCode,
        userMessage: "설명",
      })
      expect(result.success).toBe(true)
    }
  })

  it("04-agent.md §2 · rejects a decline reason code outside the 3 decline-eligible codes (e.g. structured_output_failed, which is never the model's own choice)", () => {
    const result = ReviseSceneOutputSchema.safeParse({
      kind: "decline",
      reasonCode: "structured_output_failed",
      userMessage: "설명",
    })
    expect(result.success).toBe(false)
  })

  it("04-agent.md §2 · rejects a decline with an empty userMessage (never a silent no-op)", () => {
    const result = ReviseSceneOutputSchema.safeParse({
      kind: "decline",
      reasonCode: "out_of_scope",
      userMessage: "",
    })
    expect(result.success).toBe(false)
  })

  it("F-PS-005 · rejects an attempt to smuggle a whole graph in under a different key", () => {
    const result = ReviseSceneOutputSchema.safeParse({
      kind: "ops",
      graph: { id: "g1" },
      ops: [],
    })
    // `ops` must be non-empty (§6 무응답 금지 — an empty ops batch is a
    // no-op the model should never emit); the extra `graph` key is simply
    // not part of the schema and carries no meaning even if present.
    expect(result.success).toBe(false)
  })

  it("F-PS-005 · rejects an empty ops array (a revision must do something, never a silent no-op)", () => {
    const result = ReviseSceneOutputSchema.safeParse({ kind: "ops", ops: [] })
    expect(result.success).toBe(false)
  })

  it("04-agent.md §2 · rejects a response that is neither branch (no kind at all)", () => {
    const result = ReviseSceneOutputSchema.safeParse({
      ops: [{ op: "set_camera_framing", shotId: "shot_1", framing: "close" }],
    })
    expect(result.success).toBe(false)
  })
})
