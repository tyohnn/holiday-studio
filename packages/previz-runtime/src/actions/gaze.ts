/**
 * Shared head-aiming math used by both `look_at` and `point` ("look_at도
 * 암묵 적용" — §3). Kept separate from `look_at.ts` so `point.ts` can reuse
 * it without going through the `ActionFn` wrapper (whose `beat.params`
 * discriminant is `"look_at"`, not `"point"`).
 */

import type { Vec3 } from "@previz/scene-graph"
import { ACTOR_LOOK_HEIGHT_RATIO, type JointPose } from "../rig.js"
import { degToRad, lerp, normalizeAngle } from "../internal/math.js"
import { subtract } from "../internal/vec3.js"

/** §3: "headYaw가 ±70°를 넘으면 초과분을 spineYaw로 넘긴다." */
export const HEAD_YAW_LIMIT_RAD = degToRad(70)

/** Not one of §3's numbers — a safety clamp so looking straight up/down doesn't read as a broken neck. */
const HEAD_PITCH_LIMIT_RAD = degToRad(45)

export type GazeAngles = { headYaw: number; headPitch: number; spineYawOverflow: number }

/**
 * `eyePosition`/`targetPosition` are world-space. `bodyRotationY` is the
 * actor's current facing (radians, `rotationY = 0` faces `+Z` — scene-graph
 * §1) so the returned `headYaw` is relative to the body, not the world.
 */
export function computeGazeAngles(
  eyePosition: Vec3,
  targetPosition: Vec3,
  bodyRotationY: number
): GazeAngles {
  const toTarget = subtract(targetPosition, eyePosition)
  const horizontalDist = Math.hypot(toTarget[0], toTarget[2])
  const worldYaw = Math.atan2(toTarget[0], toTarget[2])
  let headYaw = normalizeAngle(worldYaw - bodyRotationY)
  const headPitch = Math.max(
    -HEAD_PITCH_LIMIT_RAD,
    Math.min(HEAD_PITCH_LIMIT_RAD, Math.atan2(toTarget[1], horizontalDist))
  )

  let spineYawOverflow = 0
  if (headYaw > HEAD_YAW_LIMIT_RAD) {
    spineYawOverflow = headYaw - HEAD_YAW_LIMIT_RAD
    headYaw = HEAD_YAW_LIMIT_RAD
  } else if (headYaw < -HEAD_YAW_LIMIT_RAD) {
    spineYawOverflow = headYaw + HEAD_YAW_LIMIT_RAD
    headYaw = -HEAD_YAW_LIMIT_RAD
  }

  return { headYaw, headPitch, spineYawOverflow }
}

/**
 * Head/spine joints for aiming at `targetPosition` from `rootPosition`,
 * blended in from the neutral forward-facing pose by `blend01` (the
 * `ease_in_out` progress for `look_at`, or `point`'s raise/hold/return
 * envelope).
 */
export function headJointsTowards(
  rootPosition: Vec3,
  bodyRotationY: number,
  heightM: number,
  targetPosition: Vec3,
  blend01: number
): Pick<JointPose, "headYaw" | "headPitch" | "spineYaw"> {
  const eyePosition: Vec3 = [
    rootPosition[0],
    rootPosition[1] + heightM * ACTOR_LOOK_HEIGHT_RATIO,
    rootPosition[2],
  ]
  const { headYaw, headPitch, spineYawOverflow } = computeGazeAngles(
    eyePosition,
    targetPosition,
    bodyRotationY
  )
  return {
    headYaw: lerp(0, headYaw, blend01),
    headPitch: lerp(0, headPitch, blend01),
    spineYaw: lerp(0, spineYawOverflow, blend01),
  }
}
