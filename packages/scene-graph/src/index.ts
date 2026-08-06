/**
 * `@previz/scene-graph` — the SSOT contract package for Previz Studio
 * (D-03). See `docs/architecture/01-scene-graph.md` for the full spec.
 */

export {
  SCENE_GRAPH_VERSION,
  COLOR_TAGS,
  ACTION_VOCABULARY,
  Vec3Schema,
  HexSchema,
  ActorIdSchema,
  ColorKeySchema,
  BeatActionSchema,
  RefSchema,
  MetaSchema,
  EnvironmentPresetSchema,
  EnvironmentSchema,
  ActorLabelSchema,
  ActorSchema,
  PropKindSchema,
  PropSchema,
  CameraFramingSchema,
  CameraMoveSchema,
  CameraEasingSchema,
  CameraPoseSchema,
  CameraSchema,
  BeatParamsSchema,
  BeatSchema,
  ShotSchema,
  SceneGraphSchema,
} from "./schema.js"
export type {
  Vec3,
  Hex,
  ActorId,
  ColorKey,
  BeatAction,
  Ref,
  Meta,
  Environment,
  Actor,
  Prop,
  CameraPose,
  Camera,
  BeatParams,
  Beat,
  Shot,
  SceneGraph,
} from "./schema.js"

export { validate } from "./validate.js"
export type {
  ReasonCode,
  InvariantId,
  ValidationIssue,
  ValidationResult,
} from "./validate.js"

export { clamp } from "./clamp.js"
export type { ClampRule, ClampReport, ClampResult } from "./clamp.js"

export { resolveCamera } from "./camera.js"
export type { CameraIntent } from "./camera.js"

export { applyPatch } from "./patch.js"
export type {
  PatchOp,
  PatchResult,
  NudgeCameraAxis,
  NudgeActorDirection,
} from "./patch.js"

export { createVersion, restoreForward } from "./version.js"
export type { Version, VersionOrigin, RestoreResult } from "./version.js"

export {
  GroundVec2Schema,
  DraftActorRefSchema,
  DraftRefSchema,
  DraftMetaSchema,
  DraftTimeOfDaySchema,
  DraftBrightnessSchema,
  DraftEnvironmentSchema,
  DraftActorSchema,
  DraftPropSchema,
  DraftCameraSchema,
  DraftBeatParamsSchema,
  DraftBeatSchema,
  DraftShotSchema,
  SceneDraftSchema,
} from "./draft.js"
export type {
  GroundVec2,
  DraftActorRef,
  DraftRef,
  DraftMeta,
  DraftTimeOfDay,
  DraftBrightness,
  DraftEnvironment,
  DraftActor,
  DraftProp,
  DraftCamera,
  DraftBeatParams,
  DraftBeat,
  DraftShot,
  SceneDraft,
} from "./draft.js"

export { materialize } from "./materialize.js"
export type { MaterializeParams, MaterializeResult } from "./materialize.js"
