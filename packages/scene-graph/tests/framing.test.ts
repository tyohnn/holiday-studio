/**
 * `describeShotFraming` — the observation half of the contract (`04-agent.md`
 * §2's observation tools, F-PS-002/F-PS-005).
 *
 * Why this exists: the v0.1 camera defect ("배우가 걸어간 뒤의 샷은 561,600
 * 픽셀 전부가 배경") got all the way to a merged branch because *nothing in
 * the pipeline could see the result of a camera edit.* `applyPatch` reports
 * whether a patch was structurally valid, never whether the resulting shot
 * actually shows anything. The frustum math that finally caught that bug
 * lived only inside `camera-frustum.test.ts`, so it guarded the fixtures and
 * nothing else — not a user's scene, not the agent's own edits.
 *
 * This promotes that math to `src/frustum.ts` and wraps it in a per-shot
 * report the agent can call as a tool, so "did my edit break the shot?"
 * becomes answerable at runtime rather than only in CI.
 */

import { describe, expect, it } from "vitest"
import { alleyEncounter, maxBounds, singleActorMonologue } from "../fixtures/index"
import { describeShotFraming, describeGraphFraming } from "../src/frustum"
import { applyPatch } from "../src/patch"

describe("describeShotFraming (F-PS-002 · 관측)", () => {
  it("F-PS-002 · 유효한 fixture의 모든 샷이 피사체를 프레임 안에 담는다", () => {
    for (const graph of [alleyEncounter, singleActorMonologue, maxBounds]) {
      const report = describeGraphFraming(graph)
      for (const shot of report.shots) {
        expect(shot.framed, `${graph.id}/${shot.shotId}: ${shot.summary}`).toBe(
          true
        )
      }
      expect(report.framed).toBe(true)
    }
  })

  it("F-PS-002 · 피사체가 프레임을 차지하는 비율을 보고한다", () => {
    const report = describeShotFraming(singleActorMonologue, "shot_1")
    expect(report.framed).toBe(true)
    // A framed actor occupies a real, non-zero share of the frame height.
    expect(report.start.subjectHeightFraction).toBeGreaterThan(0)
    expect(report.start.subjectHeightFraction).toBeLessThanOrEqual(2)
  })

  /**
   * A lateral nudge can never push the subject out of frame: `nudge_camera`
   * moves `position` and leaves `lookAt` on the subject, so the camera keeps
   * aiming at it (measured: `right 6m` leaves `offsetX` at 0.00). Frustum
   * containment is therefore structurally true for anything `resolveCamera`
   * produced — which is what makes it a regression guard, not a user-error
   * detector.
   *
   * The failure the agent actually needs to see is the subject becoming
   * unreadable: too big to fit, or too small to see. That is reachable, and
   * it is what `fit` reports.
   */
  it("F-PS-002 · 과도하게 당기면 피사체가 프레임을 넘쳐 cropped로 보고된다", () => {
    const patched = applyPatch(singleActorMonologue, [
      { op: "nudge_camera", shotId: "shot_1", axis: "in", meters: 2 },
    ])
    expect(patched.ok, "the patch itself is structurally valid").toBe(true)
    if (!patched.ok) return

    const report = describeShotFraming(patched.graph, "shot_1")
    // Still "framed" — the camera is aimed dead at the subject...
    expect(report.framed).toBe(true)
    // ...but the subject no longer fits inside it.
    expect(report.start.subjectHeightFraction).toBeGreaterThan(1)
    expect(report.start.fit).toBe("cropped")
    expect(report.summary).toMatch(/잘립니다/)
  })

  it("F-PS-002 · 과도하게 물러나면 피사체가 작아진 것을 보고한다", () => {
    const patched = applyPatch(singleActorMonologue, [
      { op: "nudge_camera", shotId: "shot_1", axis: "out", meters: 6 },
    ])
    expect(patched.ok).toBe(true)
    if (!patched.ok) return

    const before = describeShotFraming(singleActorMonologue, "shot_1")
    const after = describeShotFraming(patched.graph, "shot_1")
    expect(before.start.fit).toBe("balanced")
    expect(after.start.subjectHeightFraction).toBeLessThan(
      before.start.subjectHeightFraction
    )
    expect(after.start.fit).toBe("small")
  })

  it("F-PS-002 · 화면 안에 들어온 배우를 보고한다 — 2인 샷 판단 근거", () => {
    const report = describeShotFraming(singleActorMonologue, "shot_1")
    expect(report.start.visibleActorIds).toContain("actor_a")

    // `alley-encounter` has two actors; each shot reports who is actually in
    // frame at that instant, which is how "두 사람이 한 화면에 잡히나" gets
    // answered without a render.
    const twoActor = describeGraphFraming(alleyEncounter)
    const counts = twoActor.shots.map((s) => s.start.visibleActorIds.length)
    expect(Math.max(...counts)).toBeGreaterThanOrEqual(1)
    for (const shot of twoActor.shots) {
      expect(shot.start.visibleActorIds.length).toBeLessThanOrEqual(
        alleyEncounter.actors.length
      )
    }
  })

  it("F-PS-002 · 존재하지 않는 샷 id는 던지지 않고 보고로 답한다", () => {
    const report = describeShotFraming(singleActorMonologue, "shot_없음")
    expect(report.framed).toBe(false)
    expect(report.found).toBe(false)
  })

  it("F-PS-002 · non-static 샷은 start와 end 양쪽을 검사한다", () => {
    const movingShot = alleyEncounter.shots.find((s) => s.camera.move !== "static")
    expect(movingShot).toBeDefined()
    if (!movingShot) return
    const report = describeShotFraming(alleyEncounter, movingShot.id)
    expect(report.end).toBeDefined()
  })
})
