/**
 * §3 `idle`: "호흡: spinePitch = 0.02·sin(2π·localT·0.25·D). 무게중심 좌우
 * 미세 이동. 루트 이동 없음."
 *
 * `D` reads as the beat's duration in seconds and `localT` as the 0..1
 * progress, so the breathing phase is `2π · (elapsed seconds) · 0.25Hz` —
 * a slow ~4s breathing cycle regardless of how long the beat is.
 *
 * The doc names a second, separate effect ("center-of-gravity subtle
 * left-right shift") but gives no formula for it, then immediately says
 * "no root movement" — read together as: convey the weight shift through
 * a joint value, not a root translation. `hipY` gets a tiny sway on top of
 * the standing height for that; the amplitude (5mm) is this
 * implementation's choice, not §3's.
 */

import type { JointPose } from "../rig.js"
import { STANDING_HIP_HEIGHT_RATIO } from "../rig.js"
import { rootPositionAndYawAt } from "../root-timeline.js"
import type { ActionFn, ActionResult } from "./types.js"

const BREATH_FREQUENCY_HZ = 0.25
const BREATH_AMPLITUDE_RAD = 0.02
const WEIGHT_SHIFT_AMPLITUDE_M = 0.005

/**
 * The pure breathing/weight-shift formula, factored out so `walk.ts` can
 * reuse it verbatim for the "idle tail" after an actor arrives early
 * within a `walk` beat (§3: "도착 후 잔여 시간은 idle").
 */
export function idleJoints(
  elapsedSec: number,
  heightM: number
): Pick<JointPose, "spinePitch" | "hipY"> {
  const breathPhase = 2 * Math.PI * BREATH_FREQUENCY_HZ * elapsedSec
  const spinePitch = BREATH_AMPLITUDE_RAD * Math.sin(breathPhase)
  const swayPhase = breathPhase / 2
  const hipY = STANDING_HIP_HEIGHT_RATIO * heightM + WEIGHT_SHIFT_AMPLITUDE_M * Math.sin(swayPhase)
  return { spinePitch, hipY }
}

export const idle: ActionFn = (beat, localT01, actor, graph): ActionResult => {
  const elapsedSec = localT01 * beat.durationSec
  const root = rootPositionAndYawAt(actor.id, beat.startSec + elapsedSec, graph)
  return { joints: idleJoints(elapsedSec, actor.heightM), root }
}
