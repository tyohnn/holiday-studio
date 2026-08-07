import { describe, expect, it } from "vitest"
import { alleyEncounter } from "../fixtures/index"
import { resolveCamera } from "../src/camera"
import { applyPatch, type PatchOp } from "../src/patch"
import type { SceneGraph } from "../src/schema"

function base(): SceneGraph {
  return structuredClone(alleyEncounter)
}

describe("applyPatch — minimality", () => {
  it("F-PS-005 · 관련 없는 샷·actor가 바뀌지 않는다 — camera-only op", () => {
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

  it("F-PS-005 · 관련 없는 샷·actor가 바뀌지 않는다 — actor rename op", () => {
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

  it("I-11 · applyPatch never touches actor.id, colorTag.key, or meta.sourcePrompt", () => {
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
  it("01-scene-graph §4 · op 목록을 원자적으로 적용한다 — 하나라도 실패하면 전체 롤백", () => {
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

  it("F-PS-005 · 실패 후 원본 버전이 그대로 재생된다", () => {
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
  it("01-scene-graph §4 · nudge_camera applies a cumulative positional delta without re-deriving from the framing table", () => {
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

  it("01-scene-graph §4 · normalize()가 영향받은 샷의 카메라만 재해석하고 무관한 샷은 그대로 둔다", () => {
    const input = base()
    // shot_1 and shot_3 are framed on actor_a; shot_2 is framed on actor_b.
    const ops: PatchOp[] = [
      { op: "move_actor", actorId: "actor_a", to: [0, 0, 0] },
    ]
    const result = applyPatch(input, ops)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    // shot_1 (dolly_in) reads actor_a's position at the shot's *start*
    // (t=0) — before actor_a's first walk beat has moved them at all — so
    // it directly reflects the new `actor.start.position` and must differ.
    expect(result.graph.shots[0]?.camera).not.toEqual(input.shots[0]?.camera)

    // shot_2 (subject actor_b) is genuinely unrelated: byte-identical.
    expect(result.graph.shots[1]?.camera).toEqual(input.shots[1]?.camera)

    // shot_3 (subject actor_a) *is* re-derived by normalize() — it's still
    // in `changedActorIds`' blast radius — but both its pose times (t=6
    // start, t=9 end) fall after actor_a's walk beats have already
    // completed (last one ends at t=5, 01-scene-graph.md §2's
    // `rootPositionAndYawAt`), so the resolved position is the walk's
    // fixed `to` destination regardless of `actor.start.position`. Its
    // camera numerics are therefore *correctly* unchanged — not because
    // normalize() skipped it (this is the exact bug the §2 fix closes:
    // shot_3 must track where actor_a actually ended up, not where they
    // started), but because that's where actor_a provably still is. Prove
    // re-derivation actually ran (rather than merely surviving untouched)
    // by checking it matches an independent `resolveCamera` call against
    // the patched graph.
    const shot3 = result.graph.shots[2]
    expect(shot3).toBeDefined()
    if (!shot3) return
    const independentlyResolved = resolveCamera(
      { framing: shot3.camera.framing, move: shot3.camera.move, subject: shot3.camera.subject },
      result.graph,
      { startSec: shot3.startSec, durationSec: shot3.durationSec }
    )
    expect(shot3.camera.start).toEqual(independentlyResolved.start)
    expect(shot3.camera.end).toEqual(independentlyResolved.end)
    expect(shot3.camera).toEqual(input.shots[2]?.camera)
  })

  it("01-scene-graph §4 · reorder_shots requires an exact permutation of existing shot ids", () => {
    const input = base()
    const ops: PatchOp[] = [
      { op: "reorder_shots", order: ["shot_2", "shot_1"] }, // missing shot_3
    ]
    const result = applyPatch(input, ops)
    expect(result.ok).toBe(false)
  })

  it("01-scene-graph §4 · add_shot pushing past the 3-shot bound gets clamped back down, with a report", () => {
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

  it("01-scene-graph §4 · remove_shot drops a shot and renormalizes timing", () => {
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
