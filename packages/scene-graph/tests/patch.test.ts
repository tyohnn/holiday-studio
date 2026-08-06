import { describe, expect, it } from "vitest"
import { alleyEncounter } from "../fixtures/index.js"
import { applyPatch, type PatchOp } from "../src/patch.js"
import type { SceneGraph } from "../src/schema.js"

function base(): SceneGraph {
  return structuredClone(alleyEncounter)
}

describe("applyPatch — minimality", () => {
  it("a camera-only op leaves actors, props, and every beats array byte-identical", () => {
    const input = base()
    const ops: PatchOp[] = [
      { op: "set_camera_framing", shotId: "shot_1", framing: "close" },
    ]

    const result = applyPatch(input, ops)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.graph.actors).toEqual(input.actors)
    expect(result.graph.props).toEqual(input.props)
    for (let i = 0; i < input.shots.length; i++) {
      expect(result.graph.shots[i]?.beats).toEqual(input.shots[i]?.beats)
    }
    // Only shot_1's camera should have moved; shot_2/shot_3 (uninvolved,
    // and not pointed at any moved actor) stay byte-identical.
    expect(result.graph.shots[1]?.camera).toEqual(input.shots[1]?.camera)
    expect(result.graph.shots[2]?.camera).toEqual(input.shots[2]?.camera)
    expect(result.graph.shots[0]?.camera.framing).toBe("close")
  })

  it("an actor-only op (rename) leaves every shot's camera byte-identical", () => {
    const input = base()
    const ops: PatchOp[] = [
      { op: "set_actor_name", actorId: "actor_b", name: "새 이름" },
    ]

    const result = applyPatch(input, ops)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    for (let i = 0; i < input.shots.length; i++) {
      expect(result.graph.shots[i]?.camera).toEqual(input.shots[i]?.camera)
    }
    expect(result.graph.actors.find((a) => a.id === "actor_b")?.name).toBe(
      "새 이름"
    )
    // Untouched actor stays identical too.
    expect(result.graph.actors.find((a) => a.id === "actor_a")).toEqual(
      input.actors.find((a) => a.id === "actor_a")
    )
  })

  it("never touches actor.id, colorTag.key, or meta.sourcePrompt", () => {
    const input = base()
    const ops: PatchOp[] = [
      { op: "set_actor_name", actorId: "actor_a", name: "다른 이름" },
      { op: "set_camera_framing", shotId: "shot_2", framing: "wide" },
      { op: "set_shot_duration", shotId: "shot_3", durationSec: 4 },
    ]

    const result = applyPatch(input, ops)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.graph.actors.map((a) => a.id)).toEqual(
      input.actors.map((a) => a.id)
    )
    expect(result.graph.actors.map((a) => a.colorTag.key)).toEqual(
      input.actors.map((a) => a.colorTag.key)
    )
    expect(result.graph.meta.sourcePrompt).toBe(input.meta.sourcePrompt)
  })
})

describe("applyPatch — atomicity", () => {
  it("rolls back the whole batch if any op fails, leaving the input untouched", () => {
    const input = base()
    const snapshot = structuredClone(input)

    const ops: PatchOp[] = [
      { op: "set_camera_framing", shotId: "shot_1", framing: "close" },
      {
        op: "set_camera_framing",
        shotId: "shot_does_not_exist",
        framing: "wide",
      },
    ]

    const result = applyPatch(input, ops)

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reason).toBe("dangling_reference")
    // The caller's original graph object must be untouched.
    expect(input).toEqual(snapshot)
  })

  it("rolls back when the final validate() step fails", () => {
    const input = base()
    const snapshot = structuredClone(input)

    // set_beat with an out-of-vocabulary action bypasses TS but not zod —
    // this makes it through op application (set_beat just stores whatever
    // Beat it's given) and fails at the final validate() stage instead.
    const ops: PatchOp[] = [
      {
        op: "set_beat",
        shotId: "shot_1",
        beat: {
          id: "beat_bad",
          actorId: "actor_a",
          // @ts-expect-error deliberately invalid action for this test
          action: "fly",
          startSec: 0,
          durationSec: 1,
          // @ts-expect-error deliberately invalid action for this test
          params: { action: "fly" },
        },
      },
    ]

    const result = applyPatch(input, ops)

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.reason).toBe("unsupported_action")
    expect(result.issues?.length).toBeGreaterThan(0)
    expect(input).toEqual(snapshot)
  })
})

describe("applyPatch — behavior", () => {
  it("nudge_camera applies a cumulative positional delta without re-deriving from the framing table", () => {
    const input = base()
    const before = input.shots[0]?.camera.start.position
    const ops: PatchOp[] = [
      { op: "nudge_camera", shotId: "shot_1", axis: "in", meters: 0.5 },
    ]
    const result = applyPatch(input, ops)
    expect(result.ok).toBe(true)
    if (!result.ok || !before) return
    const after = result.graph.shots[0]?.camera.start.position
    expect(after).not.toEqual(before)
    // lookAt (what we're framing) does not move for a nudge.
    expect(result.graph.shots[0]?.camera.start.lookAt).toEqual(
      input.shots[0]?.camera.start.lookAt
    )
  })

  it("moving an actor who is a camera subject re-derives that shot's camera, but not unrelated shots", () => {
    const input = base()
    // shot_1 and shot_3 are framed on actor_a; shot_2 is framed on actor_b.
    const ops: PatchOp[] = [
      { op: "move_actor", actorId: "actor_a", to: [0, 0, 0] },
    ]
    const result = applyPatch(input, ops)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.graph.shots[0]?.camera).not.toEqual(input.shots[0]?.camera)
    expect(result.graph.shots[2]?.camera).not.toEqual(input.shots[2]?.camera)
    expect(result.graph.shots[1]?.camera).toEqual(input.shots[1]?.camera)
  })

  it("reorder_shots requires an exact permutation of existing shot ids", () => {
    const input = base()
    const ops: PatchOp[] = [
      { op: "reorder_shots", order: ["shot_2", "shot_1"] }, // missing shot_3
    ]
    const result = applyPatch(input, ops)
    expect(result.ok).toBe(false)
  })

  it("add_shot pushing past the 3-shot bound gets clamped back down, with a report", () => {
    const input = base()
    const newShot: PatchOp = {
      op: "add_shot",
      afterShotId: "shot_3",
      shot: {
        id: "shot_extra",
        durationSec: 3,
        camera: {
          framing: "medium",
          subject: { kind: "actor", ref: "actor_a" },
          move: "static",
          easing: "linear",
          start: { position: [0, 1.6, 3], lookAt: [0, 1.5, 0], fovDeg: 45 },
        },
        beats: [],
      },
    }
    const result = applyPatch(input, [newShot])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.graph.shots).toHaveLength(3)
    expect(result.clampReports.some((r) => r.rule === "shots_merged")).toBe(
      true
    )
  })

  it("remove_shot drops a shot and renormalizes timing", () => {
    const input = base()
    const result = applyPatch(input, [{ op: "remove_shot", shotId: "shot_2" }])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.graph.shots).toHaveLength(2)
    expect(result.graph.shots.map((s) => s.id)).toEqual(["shot_1", "shot_3"])
    expect(result.graph.shots[1]?.startSec).toBe(
      result.graph.shots[0]?.durationSec
    )
  })
})
