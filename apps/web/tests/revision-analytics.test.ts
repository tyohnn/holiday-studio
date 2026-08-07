import { describe, expect, it } from "vitest"
import type { PatchOp } from "@previz/scene-graph"
import { classifyRevisionType, countChangedNodes } from "@/lib/studio/revision-analytics"

/**
 * F-PS-011 `revision_succeeded.properties.revision_type`/`changed_node_count`
 * — pure helpers over an applied `PatchOp[]`.
 */
describe("F-PS-011 · classifyRevisionType", () => {
  it("a single camera op classifies as camera", () => {
    const ops: PatchOp[] = [{ op: "nudge_camera", shotId: "shot_1", axis: "in", meters: 1 }]
    expect(classifyRevisionType(ops)).toBe("camera")
  })

  it("a single blocking op classifies as blocking", () => {
    const ops: PatchOp[] = [{ op: "move_actor", actorId: "actor_a", to: [0, 0, 0] }]
    expect(classifyRevisionType(ops)).toBe("blocking")
  })

  it("a single timing op classifies as timing", () => {
    const ops: PatchOp[] = [{ op: "set_shot_duration", shotId: "shot_1", durationSec: 4 }]
    expect(classifyRevisionType(ops)).toBe("timing")
  })

  it("ops touching more than one of camera/blocking/timing classify as mixed", () => {
    const ops: PatchOp[] = [
      { op: "nudge_camera", shotId: "shot_1", axis: "in", meters: 1 },
      { op: "move_actor", actorId: "actor_a", to: [0, 0, 0] },
    ]
    expect(classifyRevisionType(ops)).toBe("mixed")
  })

  it("multiple ops of the same single kind still classify as that kind, not mixed", () => {
    const ops: PatchOp[] = [
      { op: "nudge_camera", shotId: "shot_1", axis: "in", meters: 1 },
      { op: "set_camera_framing", shotId: "shot_2", framing: "close" },
    ]
    expect(classifyRevisionType(ops)).toBe("camera")
  })

  it("SCHEMA GAP · presentation-only ops (set_actor_name/set_environment) fall back to mixed — RevisionTypeSchema has no presentation category", () => {
    const ops: PatchOp[] = [{ op: "set_actor_name", actorId: "actor_a", name: "새 이름" }]
    expect(classifyRevisionType(ops)).toBe("mixed")
  })
})

describe("F-PS-011 · countChangedNodes", () => {
  it("counts one node for a single-shot camera op", () => {
    const ops: PatchOp[] = [{ op: "nudge_camera", shotId: "shot_1", axis: "in", meters: 1 }]
    expect(countChangedNodes(ops)).toBe(1)
  })

  it("counts distinct actors touched, not op count", () => {
    const ops: PatchOp[] = [
      { op: "nudge_actor", actorId: "actor_a", direction: "left", meters: 1 },
      { op: "face_actor", actorId: "actor_a", target: { kind: "actor", ref: "actor_b" } },
    ]
    expect(countChangedNodes(ops)).toBe(1)
  })

  it("counts multiple distinct shots touched by reorder_shots", () => {
    const ops: PatchOp[] = [{ op: "reorder_shots", order: ["shot_1", "shot_2", "shot_3"] }]
    expect(countChangedNodes(ops)).toBe(3)
  })

  it("counts a mix of shot and actor targets as separate nodes", () => {
    const ops: PatchOp[] = [
      { op: "nudge_camera", shotId: "shot_1", axis: "in", meters: 1 },
      { op: "move_actor", actorId: "actor_a", to: [0, 0, 0] },
    ]
    expect(countChangedNodes(ops)).toBe(2)
  })

  it("an empty patch touches zero nodes", () => {
    expect(countChangedNodes([])).toBe(0)
  })
})
