/**
 * Resolves an actor's root (position + facing) at an arbitrary point in
 * time, by chaining through their `walk` beats. This is the "start" that
 * §3's `walk` formula ("start → params.to 선형 보간") interpolates from —
 * for an actor's *first* walk beat that's `actor.start.position`, but for
 * any later one it's wherever the previous walk left them, not the scene
 * graph's static start pose. Every other action (idle/look_at/point/sit)
 * leaves the root untouched, so this is also how they find "where am I
 * right now" to report an unchanged root.
 *
 * Pure and non-recursive: it only inspects the actor's own beat list, so
 * `actions/walk.ts` calling this for its own "from" position, or
 * `actions/gaze.ts` calling it to find *another* actor's current position,
 * can never loop back into itself.
 */

import type { ActorId, Beat, Ref, SceneGraph, Vec3 } from "@previz/scene-graph"
import { ACTOR_LOOK_HEIGHT_RATIO } from "./rig.js"
import { clamp01, lerpVec3 } from "./internal/math.js"
import { distance, worldYawTo } from "./internal/vec3.js"

/** No walk formula in §3 gives a default speed when `speedMps` is omitted (it's `.optional()` in the schema); 1.0 m/s is a plain human walking pace. */
export const DEFAULT_WALK_SPEED_MPS = 1.0

const EPSILON_M = 1e-6

export type RootPose = { position: Vec3; rotationY: number }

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
      if (dist > EPSILON_M) rotationY = worldYawTo([to[0] - from[0], 0, to[2] - from[2]])
      continue
    }

    const elapsed = tGlobal - beat.startSec
    const walkT01 = cappedWalkDurationSec > 0 ? clamp01(elapsed / cappedWalkDurationSec) : 1
    position = lerpVec3(from, to, walkT01)
    if (dist > EPSILON_M) rotationY = worldYawTo([to[0] - from[0], 0, to[2] - from[2]])
    break
  }

  return { position, rotationY }
}

/**
 * World-space aim point for a `look_at`/`point` `target` ref: a fixed
 * `point`, a (static) prop's position, or another actor's *current*
 * animated root, lifted to roughly eye/chest height so aiming at a person
 * reads as aiming at them and not at their feet.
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
