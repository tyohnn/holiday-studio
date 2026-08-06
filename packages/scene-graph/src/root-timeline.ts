/**
 * Resolves an actor's root (position + facing) at an arbitrary point in
 * time, by chaining through their `walk` beats. This is the "start" that
 * `03-runtime.md` §3's `walk` formula ("start → params.to 선형 보간")
 * interpolates from — for an actor's *first* walk beat that's
 * `actor.start.position`, but for any later one it's wherever the previous
 * walk left them, not the scene graph's static start pose. Every other
 * action (idle/look_at/point/sit) leaves the root untouched, so this is
 * also how they find "where am I right now" to report an unchanged root.
 *
 * Lives in `@previz/scene-graph`, not `previz-runtime`: an actor's position
 * at time `t` is a pure derivation from beats and walk targets — contract
 * data, not a rendering concern (`01-scene-graph.md` §2, "카메라는 그
 * 시점의 피사체 위치로 해석한다"). `resolveCamera` (`./camera.ts`) needs the
 * exact same derivation `previz-runtime`'s actions do; keeping two copies
 * is what produced the "camera aims at where the actor used to be" bug this
 * module's move fixes. `previz-runtime` re-exports these from
 * `@previz/scene-graph` instead of keeping its own copy.
 *
 * Pure and non-recursive: it only inspects the actor's own beat list, so
 * `previz-runtime`'s `actions/walk.ts` calling this for its own "from"
 * position, or `actions/gaze.ts` calling it (via `resolveRefPosition`) to
 * find *another* actor's current position, can never loop back into itself.
 */

import type { ActorId, Beat, Ref, SceneGraph, Vec3 } from "./schema"
import { distance, forwardToYaw, lerpVec3 } from "./internal/vec3"

/** No walk formula in §3 gives a default speed when `speedMps` is omitted (it's `.optional()` in the schema); 1.0 m/s is a plain human walking pace. */
export const DEFAULT_WALK_SPEED_MPS = 1.0

/**
 * Approximate eye/chest height as a fraction of standing height, above an
 * actor's ground position. Shared by `resolveRefPosition` below (an actor's
 * current aim-at height) and `camera.ts`'s subject resolution, so a camera
 * framed on an actor and an actor looking at that same actor agree on "eye
 * level".
 */
export const ACTOR_LOOK_HEIGHT_RATIO = 0.9

const EPSILON_M = 1e-6

export type RootPose = { position: Vec3; rotationY: number }

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function actorBeatsSortedByStart(actorId: ActorId, graph: SceneGraph): Beat[] {
  return graph.shots
    .flatMap((shot) => shot.beats)
    .filter((beat) => beat.actorId === actorId)
    .slice()
    .sort((a, b) => a.startSec - b.startSec)
}

export function rootPositionAndYawAt(
  actorId: ActorId,
  tGlobal: number,
  graph: SceneGraph
): RootPose {
  const actor = graph.actors.find((a) => a.id === actorId)
  if (!actor) {
    return { position: [0, 0, 0], rotationY: 0 }
  }

  let position: Vec3 = actor.start.position
  let rotationY = actor.start.rotationY

  for (const beat of actorBeatsSortedByStart(actorId, graph)) {
    if (beat.params.action !== "walk" || tGlobal < beat.startSec) {
      continue
    }
    const from = position
    const to = beat.params.to
    const speedMps = beat.params.speedMps ?? DEFAULT_WALK_SPEED_MPS
    const dist = distance(from, to)
    const walkDurationSec = speedMps > 0 ? dist / speedMps : 0
    const cappedWalkDurationSec = Math.min(walkDurationSec, beat.durationSec)

    const beatEnd = beat.startSec + beat.durationSec
    if (tGlobal >= beatEnd) {
      position = to
      if (dist > EPSILON_M) rotationY = forwardToYaw([to[0] - from[0], 0, to[2] - from[2]])
      continue
    }

    const elapsed = tGlobal - beat.startSec
    const walkT01 = cappedWalkDurationSec > 0 ? clamp01(elapsed / cappedWalkDurationSec) : 1
    position = lerpVec3(from, to, walkT01)
    if (dist > EPSILON_M) rotationY = forwardToYaw([to[0] - from[0], 0, to[2] - from[2]])
    break
  }

  return { position, rotationY }
}

/**
 * World-space aim point for a `look_at`/`point` `target` ref (or, since the
 * move, a camera `subject` ref too): a fixed `point`, a (static) prop's
 * position, or another actor's *current* animated root, lifted to roughly
 * eye/chest height so aiming at a person reads as aiming at them and not at
 * their feet.
 */
export function resolveRefPosition(ref: Ref, tGlobal: number, graph: SceneGraph): Vec3 {
  if (ref.kind === "point") {
    return ref.at
  }
  if (ref.kind === "prop") {
    const prop = graph.props.find((p) => p.id === ref.ref)
    return prop ? prop.position : [0, 0, 0]
  }
  const actor = graph.actors.find((a) => a.id === ref.ref)
  if (!actor) {
    return [0, 0, 0]
  }
  const { position } = rootPositionAndYawAt(ref.ref, tGlobal, graph)
  return [position[0], position[1] + actor.heightM * ACTOR_LOOK_HEIGHT_RATIO, position[2]]
}
