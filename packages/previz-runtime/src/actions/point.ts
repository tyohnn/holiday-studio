/**
 * §3 `point`: "타깃 쪽 팔의 shoulderPitch/Yaw를 타깃 방향으로 올리고
 * elbow → 0. 0→피크 40%, 유지 40%, 복귀 20%. look_at도 암묵 적용."
 */

import { ACTOR_LOOK_HEIGHT_RATIO, REST_ELBOW_BEND_RAD, type LimbPose } from "../rig.js"
import { applyEasing, clamp, degToRad, normalizeAngle } from "../internal/math.js"
import { subtract } from "../internal/vec3.js"
import { rootPositionAndYawAt, resolveRefPosition } from "../root-timeline.js"
import { headJointsTowards } from "./gaze.js"
import type { ActionFn, ActionResult } from "./types.js"
import type { Vec3 } from "@previz/scene-graph"

const PEAK_END_T = 0.4
const HOLD_END_T = 0.8
const SHOULDER_RAISE_LIMIT_RAD = degToRad(80)

/** 0 -> 1 over 0..40%, holds at 1 over 40..80%, eases back to 0 over 80..100% (§3's raise/hold/return envelope). */
function pointEnvelope(localT01: number): number {
  if (localT01 < PEAK_END_T) {
    return applyEasing("ease_in_out", localT01 / PEAK_END_T)
  }
  if (localT01 < HOLD_END_T) {
    return 1
  }
  return 1 - applyEasing("ease_in_out", (localT01 - HOLD_END_T) / (1 - HOLD_END_T))
}

export const point: ActionFn = (beat, localT01, actor, graph): ActionResult => {
  if (beat.params.action !== "point") {
    throw new Error(`point action received mismatched params for beat "${beat.id}"`)
  }

  const globalT = beat.startSec + localT01 * beat.durationSec
  const root = rootPositionAndYawAt(actor.id, globalT, graph)
  const targetPosition = resolveRefPosition(beat.params.target, globalT, graph)

  const shoulderHeight = root.position[1] + actor.heightM * ACTOR_LOOK_HEIGHT_RATIO
  const shoulderPosition: Vec3 = [root.position[0], shoulderHeight, root.position[2]]
  const toTarget = subtract(targetPosition, shoulderPosition)
  const worldYaw = Math.atan2(toTarget[0], toTarget[2])
  const localYaw = normalizeAngle(worldYaw - root.rotationY)
  const horizontalDist = Math.hypot(toTarget[0], toTarget[2])
  const elevation = Math.atan2(toTarget[1], horizontalDist)

  const envelope = pointEnvelope(localT01)
  const armPose: LimbPose = {
    shoulderPitch: clamp(elevation, -SHOULDER_RAISE_LIMIT_RAD, SHOULDER_RAISE_LIMIT_RAD) * envelope,
    shoulderYaw: localYaw * envelope,
    // "elbow → 0" at the peak; relaxes back to the natural resting bend as the envelope falls.
    elbow: REST_ELBOW_BEND_RAD * (1 - envelope),
  }

  // `localYaw > 0` means the target is to the actor's right, matching
  // `rotateAroundY(forward, +90) === +X` (see scene-graph's `camera.ts`
  // `over_shoulder` framing, which calls that same +90 rotation "right").
  const isTargetOnRight = localYaw >= 0

  return {
    root,
    joints: {
      ...headJointsTowards(root.position, root.rotationY, actor.heightM, targetPosition, envelope),
      ...(isTargetOnRight ? { armR: armPose } : { armL: armPose }),
    },
  }
}
