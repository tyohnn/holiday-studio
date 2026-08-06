/**
 * Regression guard called for by `01-scene-graph.md` §2's "카메라는 그
 * 시점의 피사체 위치로 해석한다": for every fixture, every shot, the
 * subject must actually be inside the camera's frustum at the pose
 * time(s) that apply to it (start / midpoint / end — see the doc's table).
 *
 * This is the guard that would have caught the original bug:
 * `alley-encounter` shot 3 (t=6..9) had `actor_a` already walked to
 * `[-0.5,0,0]`, but `resolveCamera` still framed `actor.start.position`
 * (`[-1.5,0,-4]`) — a scene that "plays" (every prior unit test passed)
 * while a GPU readback showed 0 of 561,600 pixels non-background. Before
 * the fix, this test failed exactly there (and, it turns out, on two more
 * shots where the subject walks *during* a moving-camera shot) — see the
 * implementation report for the captured "before" run.
 *
 * Pure projection math only (no three.js, no WebGL, per §2's regression
 * note): builds a camera-space basis from `CameraPose.position`/`lookAt`,
 * projects the subject's ground-truth position into that space, and checks
 * standard symmetric-frustum bounds (depth in `[near, far]`, lateral offset
 * within the vertical/horizontal half-FOV at that depth). `near`/`far`
 * (0.1/200) and aspect (9:16) match `previz-runtime`'s
 * `PrevizCanvas.tsx` R3F camera.
 *
 * The subject's ground-truth position is computed independently of
 * `resolveCamera`'s own internals via the *public* `resolveRefPosition` —
 * the same actor-root-position-over-time derivation `resolveCamera` itself
 * now uses (moved here from `previz-runtime` — see `root-timeline.ts`) —
 * so this test still meaningfully exercises "did `resolveCamera` sample
 * the subject at the *correct time*", not just "does `CameraPose.lookAt`
 * trivially equal itself".
 */

import { describe, expect, it } from "vitest"
import { alleyEncounter, maxBounds, singleActorMonologue } from "../fixtures/index"
import { resolveRefPosition } from "../src/root-timeline"
import type { CameraPose, SceneGraph, Vec3 } from "../src/schema"

// ---------------------------------------------------------------------------
// Pure frustum containment.
// ---------------------------------------------------------------------------

/** Matches `previz-runtime`'s `PrevizCanvas.tsx` R3F camera (`near: 0.1, far: 200`). */
const NEAR = 0.1
const FAR = 200
/** 9:16 portrait frame (§1). */
const ASPECT_WIDTH_OVER_HEIGHT = 9 / 16

function vsub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
function vdot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
function vcross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
function vlen(a: Vec3): number {
  return Math.sqrt(vdot(a, a))
}
function vnorm(a: Vec3): Vec3 {
  const l = vlen(a)
  return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]
}

type FrustumCheck = { inside: boolean; reason: string }

function isInsideFrustum(pose: CameraPose, point: Vec3): FrustumCheck {
  const forward = vnorm(vsub(pose.lookAt, pose.position))
  // Degenerate-up guard: if `forward` is (near-)parallel to world-up, fall
  // back to a different reference so `cross` doesn't collapse to zero.
  const worldUp: Vec3 = Math.abs(forward[1]) > 0.999 ? [0, 0, 1] : [0, 1, 0]
  const right = vnorm(vcross(forward, worldUp))
  const up = vcross(right, forward)

  const rel = vsub(point, pose.position)
  const depth = vdot(rel, forward)
  const lateralRight = vdot(rel, right)
  const lateralUp = vdot(rel, up)

  if (depth <= NEAR || depth >= FAR) {
    return { inside: false, reason: `depth ${depth.toFixed(2)}m outside (${NEAR}, ${FAR})` }
  }

  const halfFovYRad = (pose.fovDeg / 2) * (Math.PI / 180)
  const halfHeight = depth * Math.tan(halfFovYRad)
  const halfWidth = halfHeight * ASPECT_WIDTH_OVER_HEIGHT

  if (Math.abs(lateralUp) > halfHeight) {
    return {
      inside: false,
      reason: `vertical offset ${lateralUp.toFixed(2)}m exceeds half-height ${halfHeight.toFixed(2)}m`,
    }
  }
  if (Math.abs(lateralRight) > halfWidth) {
    return {
      inside: false,
      reason: `horizontal offset ${lateralRight.toFixed(2)}m exceeds half-width ${halfWidth.toFixed(2)}m`,
    }
  }
  return { inside: true, reason: "ok" }
}

// ---------------------------------------------------------------------------

describe("resolveCamera frustum regression guard (01-scene-graph.md §2)", () => {
  const fixtures: { name: string; graph: SceneGraph }[] = [
    { name: "alley-encounter", graph: alleyEncounter },
    { name: "single-actor-monologue", graph: singleActorMonologue },
    { name: "max-bounds", graph: maxBounds },
  ]

  for (const { name, graph } of fixtures) {
    for (const shot of graph.shots) {
      const midSec = shot.startSec + shot.durationSec / 2
      const endSec = shot.startSec + shot.durationSec

      it(`${name}/${shot.id} (${shot.camera.framing}/${shot.camera.move}) · start pose frames the subject`, () => {
        // §2's table: static reads the subject at the shot's midpoint;
        // every other move reads it at the shot's start.
        const t = shot.camera.move === "static" ? midSec : shot.startSec
        const subjectPos = resolveRefPosition(shot.camera.subject, t, graph)
        const result = isInsideFrustum(shot.camera.start, subjectPos)
        expect(result.inside, `${name}/${shot.id} start @t=${t}: ${result.reason}`).toBe(true)
      })

      if (shot.camera.move !== "static") {
        it(`${name}/${shot.id} (${shot.camera.framing}/${shot.camera.move}) · end pose frames the subject`, () => {
          const end = shot.camera.end
          expect(end, `${name}/${shot.id}: non-static move must have an end pose`).toBeDefined()
          if (!end) return
          const subjectPos = resolveRefPosition(shot.camera.subject, endSec, graph)
          const result = isInsideFrustum(end, subjectPos)
          expect(result.inside, `${name}/${shot.id} end @t=${endSec}: ${result.reason}`).toBe(true)
        })
      }
    }
  }
})
