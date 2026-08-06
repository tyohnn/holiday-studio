/**
 * `@previz/agent` — the Scene Planning Agent (`docs/architecture/04-agent.md`).
 * Two entry points: `plan_scene` (prompt -> valid `SceneGraph`) and
 * `revise_scene` (graph + utterance -> patched `SceneGraph`, via
 * `PatchOp[]` only — never a whole graph). See `plan-scene.ts` /
 * `revise-scene.ts` for the full pipelines.
 */

export { planScene, planSceneTool } from "./plan-scene.js"
export type {
  PlanSceneInput,
  PlanSceneResult,
  PlanSceneSuccess,
  PlanSceneFailure,
} from "./plan-scene.js"

export { reviseScene, reviseSceneTool } from "./revise-scene.js"
export type {
  ReviseSceneInput,
  ReviseSceneResult,
  ReviseSceneSuccess,
  ReviseSceneFailure,
} from "./revise-scene.js"

export { toAgentFailure } from "./reason-codes.js"
export type { AgentFailure } from "./reason-codes.js"

export { PatchOpSchema, ReviseSceneOutputSchema } from "./patch-schema.js"
export type { PatchOpInput, ReviseSceneOutput } from "./patch-schema.js"

export { DEFAULT_MODEL_ID, resolveModelId, getDefaultModel } from "./model.js"

export { PLAN_SCENE_SYSTEM_PROMPT, REVISE_SCENE_SYSTEM_PROMPT } from "./prompts.js"
