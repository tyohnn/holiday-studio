/**
 * `@previz/previz-runtime` — the deterministic previz player
 * (`docs/architecture/03-runtime.md`).
 *
 * This barrel only re-exports the pure layer (`evaluate`, the rig, the
 * actions, the camera, the export stepper) — no React, no three.js. Import
 * `@previz/previz-runtime/react` for the R3F bindings.
 */

export { evaluate } from "./evaluate.js"
export type { ActorFrame, EvaluateOptions, FrameState } from "./evaluate.js"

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
} from "./rig.js"
export type { JointPose, LegPose, LimbPose, RigDimensions } from "./rig.js"

export { ACTIONS, idle, walk, lookAt, point, sit } from "./actions/index.js"
export type { ActionFn, ActionResult } from "./actions/index.js"

export { evaluateCamera, createHandheldNoise } from "./camera.js"
export type { CameraFrame } from "./camera.js"

export { rootPositionAndYawAt, resolveRefPosition, DEFAULT_WALK_SPEED_MPS } from "./root-timeline.js"
export type { RootPose } from "./root-timeline.js"

export { evaluateActorFrame, CROSSFADE_SEC } from "./timeline.js"
export type { Action } from "./timeline.js"

export {
  computeTotalFrames,
  frameTimeSec,
  iterateFrameTimes,
  renderFrames,
} from "./export.js"
export type { RenderFrameCallback, RenderFramesOptions } from "./export.js"
