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

export { toAgentFailure } from "./reason-codes"
export type { AgentFailure } from "./reason-codes"

export { PatchOpSchema, ReviseSceneOutputSchema } from "./patch-schema"
export type { PatchOpInput, ReviseSceneOutput } from "./patch-schema"

export { DEFAULT_MODEL_ID, resolveModelId, getDefaultModel } from "./model"

export { PLAN_SCENE_SYSTEM_PROMPT, REVISE_SCENE_SYSTEM_PROMPT } from "./prompts"
