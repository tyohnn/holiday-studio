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
import { isInsideFrustum } from "../src/frustum"
import { resolveRefPosition } from "../src/root-timeline"
import type { SceneGraph } from "../src/schema"

// The projection math this guard is built on used to live here, where it
// could only ever protect the fixtures below. It now lives in
// `src/frustum.ts` so the agent can run the same check on a *user's* scene at
// runtime (`check_framing`) — see `tests/framing.test.ts`. This file keeps
// its original job: asserting that `resolveCamera` samples the subject at the
// correct time for every fixture, every shot.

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
