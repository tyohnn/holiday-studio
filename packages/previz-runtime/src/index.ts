/**
 * `@previz/previz-runtime` — the deterministic previz player
 * (`docs/architecture/03-runtime.md`).
 *
 * This barrel only re-exports the pure layer (`evaluate`, the rig, the
 * actions, the camera, the export stepper) — no React, no three.js. Import
 * `@previz/previz-runtime/react` for the R3F bindings.
 */

export { shotIndexAtTime, shotLocalTime, totalDurationFromShots } from "./shot-lookup"
export type { ShotRange } from "./shot-lookup"

export { evaluate } from "./evaluate"
export type { ActorFrame, EvaluateOptions, FrameState } from "./evaluate"

export {
  computeRigDimensions,
  lerpJointPose,
  mergeJointPose,
  restJointPose,
  RIG_PROPORTIONS,
  STANDING_HIP_HEIGHT_RATIO,
  SIT_HIP_HEIGHT_RATIO,
  ACTOR_LOOK_HEIGHT_RATIO,
  REST_ELBOW_BEND_RAD,
} from "./rig"
export type { JointPose, LegPose, LimbPose, RigDimensions } from "./rig"

export { ACTIONS, idle, walk, lookAt, point, sit } from "./actions/index"
export type { ActionFn, ActionResult } from "./actions/index"

export { evaluateCamera, createHandheldNoise } from "./camera"
export type { CameraFrame } from "./camera"

export { rootPositionAndYawAt, resolveRefPosition, DEFAULT_WALK_SPEED_MPS } from "./root-timeline"
export type { RootPose } from "./root-timeline"

export { evaluateActorFrame, CROSSFADE_SEC } from "./timeline"
export type { Action } from "./timeline"

export {
  computeTotalFrames,
  frameTimeSec,
  iterateFrameTimes,
  renderFrames,
} from "./export"
export type { RenderFrameCallback, RenderFramesOptions } from "./export"
