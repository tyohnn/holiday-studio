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
  CameraOffsetSchema,
  BeatParamsSchema,
  BeatSchema,
  ShotSchema,
  SceneGraphSchema,
} from "./schema"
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
  CameraOffset,
  BeatParams,
  Beat,
  Shot,
  SceneGraph,
} from "./schema"

export { validate } from "./validate"
export type {
  ReasonCode,
  InvariantId,
  ValidationIssue,
  ValidationResult,
} from "./validate"

export { clamp } from "./clamp"
export type { ClampRule, ClampReport, ClampResult } from "./clamp"

export { resolveCamera } from "./camera"
export type { CameraIntent, ShotTiming } from "./camera"

export {
  describeShotFraming,
  describeGraphFraming,
  isInsideFrustum,
  projectToFrame,
  classifyFit,
  FRUSTUM_NEAR,
  FRUSTUM_FAR,
  ASPECT_WIDTH_OVER_HEIGHT,
} from "./frustum"
export type {
  FramePoint,
  FrustumCheck,
  SubjectFit,
  PoseFraming,
  ShotFramingReport,
  GraphFramingReport,
} from "./frustum"

export {
  rootPositionAndYawAt,
  resolveRefPosition,
  DEFAULT_WALK_SPEED_MPS,
  ACTOR_LOOK_HEIGHT_RATIO,
} from "./root-timeline"
export type { RootPose } from "./root-timeline"

export { applyPatch } from "./patch"
export type {
  PatchOp,
  PatchResult,
  NudgeCameraAxis,
  NudgeActorDirection,
} from "./patch"

export { createVersion, restoreForward } from "./version"
export type { Version, VersionOrigin, RestoreResult } from "./version"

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
} from "./draft"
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
} from "./draft"

export { materialize } from "./materialize"
export type { MaterializeParams, MaterializeResult } from "./materialize"
