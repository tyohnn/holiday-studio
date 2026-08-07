/**
 * §3 `walk`: "start → params.to 선형 보간. 보폭 주기 = speedMps / 0.75m.
 * 다리 각도 = 0.5·sin(2π·phase), 팔은 역위상. 진행 방향으로 rotationY
 * 정렬. 도착 후 잔여 시간은 idle."
 *
 * "start" is the actor's root at the *beginning of this beat*, which
 * `@previz/scene-graph`'s `root-timeline.ts` resolves by chaining through
 * earlier `walk` beats — not `actor.start`, which is only correct for an
 * actor's first beat.
 *
 * "보폭 주기 = speedMps / 0.75m" is dimensionally a *frequency*
 * (m/s ÷ m = 1/s), not a period, despite "주기" (period) in the prose;
 * taken literally as written: strideFrequencyHz = speedMps / 0.75.
 */

import { rootPositionAndYawAt, DEFAULT_WALK_SPEED_MPS } from "@previz/scene-graph"
import { STANDING_HIP_HEIGHT_RATIO } from "../rig"
import { distance } from "../internal/vec3"
import { idleJoints } from "./idle"
import type { ActionFn, ActionResult } from "./types"

const STRIDE_LENGTH_M = 0.75
const LEG_SWING_AMPLITUDE_RAD = 0.5
const ARM_SWING_AMPLITUDE_RAD = 0.35
const REST_ELBOW_BEND_RAD = 0.15

export const walk: ActionFn = (beat, localT01, actor, graph): ActionResult => {
  if (beat.params.action !== "walk") {
    // BeatSchema.superRefine enforces beat.action === beat.params.action,
    // so a validated graph never reaches this. Guards purely for TS's
    // discriminated-union narrowing (no `any`/`!`).
    throw new Error(`walk action received non-walk params for beat "${beat.id}"`)
  }

  const elapsedSec = localT01 * beat.durationSec
  const globalT = beat.startSec + elapsedSec
  const root = rootPositionAndYawAt(actor.id, globalT, graph)
  const from = rootPositionAndYawAt(actor.id, beat.startSec, graph).position
  const to = beat.params.to
  const speedMps = beat.params.speedMps ?? DEFAULT_WALK_SPEED_MPS
  const dist = distance(from, to)
  const walkDurationSec = speedMps > 0 ? dist / speedMps : 0
  const cappedWalkDurationSec = Math.min(walkDurationSec, beat.durationSec)
  const stillWalking = cappedWalkDurationSec > 0 && elapsedSec < cappedWalkDurationSec

  if (!stillWalking) {
    const idleElapsedSec = Math.max(elapsedSec - cappedWalkDurationSec, 0)
    return { joints: idleJoints(idleElapsedSec, actor.heightM), root }
  }

  const strideFrequencyHz = speedMps / STRIDE_LENGTH_M
  const phase = 2 * Math.PI * strideFrequencyHz * elapsedSec
  const legSwing = LEG_SWING_AMPLITUDE_RAD * Math.sin(phase)
  const armSwing = ARM_SWING_AMPLITUDE_RAD * Math.sin(phase)

  return {
    root,
    joints: {
      hipY: STANDING_HIP_HEIGHT_RATIO * actor.heightM,
      legL: { hip: legSwing, knee: Math.max(0, legSwing) * 0.6 },
      legR: { hip: -legSwing, knee: Math.max(0, -legSwing) * 0.6 },
      // "팔은 역위상" (arms opposite phase to the legs): armR swings with
      // legL's phase and vice versa, the usual contralateral walking gait.
      armL: { shoulderPitch: -armSwing, shoulderYaw: 0, elbow: REST_ELBOW_BEND_RAD },
      armR: { shoulderPitch: armSwing, shoulderYaw: 0, elbow: REST_ELBOW_BEND_RAD },
    },
  }
}
