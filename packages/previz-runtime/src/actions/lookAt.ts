/**
 * §3 `look_at`: "타깃 월드 좌표로 headYaw/headPitch를 ease_in_out으로
 * 회전." — the whole beat eases the head from neutral (facing forward) to
 * the target angle; the easing *is* the rotation, there's no separate
 * "hold" phase like `point` has.
 */

import { applyEasing } from "../internal/math.js"
import { rootPositionAndYawAt, resolveRefPosition } from "../root-timeline.js"
import { headJointsTowards } from "./gaze.js"
import type { ActionFn, ActionResult } from "./types.js"

export const lookAt: ActionFn = (beat, localT01, actor, graph): ActionResult => {
  if (beat.params.action !== "look_at") {
    throw new Error(`look_at action received mismatched params for beat "${beat.id}"`)
  }

  const globalT = beat.startSec + localT01 * beat.durationSec
  const root = rootPositionAndYawAt(actor.id, globalT, graph)
  const targetPosition = resolveRefPosition(beat.params.target, globalT, graph)
  const eased = applyEasing("ease_in_out", localT01)

  return {
    root,
    joints: headJointsTowards(root.position, root.rotationY, actor.heightM, targetPosition, eased),
  }
}
