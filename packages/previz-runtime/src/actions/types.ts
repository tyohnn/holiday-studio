/**
 * The shared shape of the 5 procedural actions (`docs/architecture/03-runtime.md`
 * §3): "각 동작은 `(beat, localT01, actor, graph) → Partial<JointPose> &
 * rootDelta`인 순수 함수다."
 *
 * `root` here is not a *delta* to add to some previous frame (there is no
 * previous frame — `evaluate` is stateless) — it's the actor's fully
 * resolved root pose for this instant, as found by
 * `@previz/scene-graph`'s `root-timeline.ts` (`rootPositionAndYawAt`).
 * Every action returns it (even the ones that never move the root) so the
 * caller never has to guess what the root should default to.
 */

import type { Actor, Beat, RootPose, SceneGraph } from "@previz/scene-graph"
import type { JointPose } from "../rig"

export type ActionResult = {
  joints: Partial<JointPose>
  root: RootPose
}

export type ActionFn = (
  beat: Beat,
  localT01: number,
  actor: Actor,
  graph: SceneGraph
) => ActionResult
