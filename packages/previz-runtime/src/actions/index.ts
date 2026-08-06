import type { BeatAction } from "@previz/scene-graph"
import { idle } from "./idle.js"
import { walk } from "./walk.js"
import { lookAt } from "./lookAt.js"
import { point } from "./point.js"
import { sit } from "./sit.js"
import type { ActionFn } from "./types.js"

/** Dispatch table for the 5-verb action vocabulary (`ACTION_VOCABULARY` in `@previz/scene-graph`). */
export const ACTIONS: Record<BeatAction, ActionFn> = {
  idle,
  walk,
  look_at: lookAt,
  point,
  sit,
}

export { idle, walk, lookAt, point, sit }
export type { ActionFn, ActionResult } from "./types.js"
export { computeGazeAngles, headJointsTowards, HEAD_YAW_LIMIT_RAD } from "./gaze.js"
