/**
 * `@previz/agent` — the Scene Planning Agent (`docs/architecture/04-agent.md`).
 * Two entry points: `plan_scene` (prompt -> valid `SceneGraph`) and
 * `revise_scene` (graph + utterance -> patched `SceneGraph`, via
 * `PatchOp[]` only — never a whole graph). See `plan-scene.ts` /
 * `revise-scene.ts` for the full pipelines.
 */

export { planScene, planSceneTool } from "./plan-scene"
export type {
  PlanSceneInput,
  PlanSceneResult,
  PlanSceneSuccess,
  PlanSceneFailure,
} from "./plan-scene"

export { reviseScene, reviseSceneTool } from "./revise-scene"
export type {
  ReviseSceneInput,
  ReviseSceneResult,
  ReviseSceneSuccess,
  ReviseSceneFailure,
} from "./revise-scene"

export { reviseSceneAgentic, MAX_STEPS } from "./revise-agent"
export type { LoopUsage } from "./revise-agent"
export type {
  ReviseSceneAgenticInput,
  ReviseSceneAgenticResult,
  ReviseSceneAgenticSuccess,
  ReviseSceneAgenticFailure,
} from "./revise-agent"

export { createSceneSession } from "./session"
export type {
  SceneSession,
  SceneSessionTools,
  SessionResult,
  SessionDecline,
  ReadGraphOutput,
  ApplyOpsOutput,
} from "./session"

export {
  inspectScene,
  inspectSceneTool,
  checkFraming,
  checkFramingTool,
} from "./observe"
export type {
  SceneInspection,
  InspectedActor,
  InspectedProp,
  InspectedShot,
  FramingCheck,
} from "./observe"

export { toAgentFailure } from "./reason-codes"
export type { AgentFailure } from "./reason-codes"

export { PatchOpSchema, ReviseSceneOutputSchema } from "./patch-schema"
export type { PatchOpInput, ReviseSceneOutput } from "./patch-schema"

export { DEFAULT_MODEL_ID, resolveModelId, getDefaultModel } from "./model"

export {
  PLAN_SCENE_SYSTEM_PROMPT,
  REVISE_SCENE_SYSTEM_PROMPT,
  REVISE_AGENT_SYSTEM_PROMPT,
} from "./prompts"
