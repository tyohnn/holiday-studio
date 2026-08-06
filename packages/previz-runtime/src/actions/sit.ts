/**
 * §3 `sit`: "hipY를 앉은 높이(0.26h 또는 params.target 소품 상단)로
 * 내리고 legHip ≈ -90°, knee ≈ 90°. 진입 30%는 보간."
 *
 * `params.target` is `RefSchema.optional()` (any ref kind), but "소품
 * 상단" (prop's top) only makes sense for a `prop` ref; `actor`/`point`
 * targets fall back to the plain `0.26h` height.
 */

import { applyEasing, clamp01, degToRad } from "../internal/math.js"
import { STANDING_HIP_HEIGHT_RATIO, SIT_HIP_HEIGHT_RATIO } from "../rig.js"
import { rootPositionAndYawAt } from "../root-timeline.js"
import type { ActionFn, ActionResult } from "./types.js"

const ENTRY_FRACTION = 0.3
const SIT_LEG_HIP_RAD = degToRad(-90)
const SIT_LEG_KNEE_RAD = degToRad(90)

export const sit: ActionFn = (beat, localT01, actor, graph): ActionResult => {
  if (beat.params.action !== "sit") {
    throw new Error(`sit action received mismatched params for beat "${beat.id}"`)
  }

  const globalT = beat.startSec + localT01 * beat.durationSec
  const root = rootPositionAndYawAt(actor.id, globalT, graph)

  let seatHeightM = actor.heightM * SIT_HIP_HEIGHT_RATIO
  const target = beat.params.target
  if (target && target.kind === "prop") {
    const prop = graph.props.find((p) => p.id === target.ref)
    if (prop) {
      seatHeightM = prop.position[1] + prop.size[1]
    }
  }

  const entryT01 = ENTRY_FRACTION > 0 ? clamp01(localT01 / ENTRY_FRACTION) : 1
  const eased = applyEasing("ease_in_out", entryT01)
  const standingHipY = STANDING_HIP_HEIGHT_RATIO * actor.heightM

  return {
    root,
    joints: {
      hipY: standingHipY + (seatHeightM - standingHipY) * eased,
      legL: { hip: SIT_LEG_HIP_RAD * eased, knee: SIT_LEG_KNEE_RAD * eased },
      legR: { hip: SIT_LEG_HIP_RAD * eased, knee: SIT_LEG_KNEE_RAD * eased },
    },
  }
}
