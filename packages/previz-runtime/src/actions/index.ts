import type { BeatAction } from "@previz/scene-graph"
import { idle } from "./idle"
import { walk } from "./walk"
import { lookAt } from "./lookAt"
import { point } from "./point"
import { sit } from "./sit"
import type { ActionFn } from "./types"

/** Dispatch table for the 5-verb action vocabulary (`ACTION_VOCABULARY` in `@previz/scene-graph`). */
export const ACTIONS: Record<BeatAction, ActionFn> = {
  idle,
  walk,
  look_at: lookAt,
  point,
  sit,
}

export { idle, walk, lookAt, point, sit }
export type { ActionFn, ActionResult } from "./types"
export { computeGazeAngles, headJointsTowards, HEAD_YAW_LIMIT_RAD } from "./gaze"
