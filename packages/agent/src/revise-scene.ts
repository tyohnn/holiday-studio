/**
 * `revise_scene` (`04-agent.md` §2): current `SceneGraph` + user utterance
 * -> **`PatchOp[]` only** -> `applyPatch()`. The model is structurally
 * prevented from emitting a whole graph — `ReviseSceneOutputSchema`
 * (`patch-schema.ts`) only has room for `{ ops: PatchOp[] }`, so there is
 * no field the model could put a full `SceneGraph` into even if it tried.
 *
 * Unlike `plan_scene`, there is no repair pass here: `F-PS-005`'s state
 * machine (`docs/specs/features.md`) is "입력, interpreting, validating,
 * applied, failed" — no "repairing" state, unlike F-PS-002's "parsing,
 * validating, repairing, ready, failed". A failed revision rolls back to
 * the existing graph and returns a reason code (`applyPatch` already does
 * the rollback); the existing scene keeps playing rather than the user
 * waiting on a second model round-trip mid-edit.
 */

import { WorkflowAgent, Output, type ModelCallStreamPart } from "@ai-sdk/workflow"
import { tool, type LanguageModel, type Tool } from "ai"
import { z } from "zod"
import {
  applyPatch,
  SceneGraphSchema,
  type ClampReport,
  type PatchOp,
  type SceneGraph,
} from "@previz/scene-graph"
import { ReviseSceneOutputSchema } from "./patch-schema.js"
import { getDefaultModel } from "./model.js"
import { toAgentFailure, type AgentFailure } from "./reason-codes.js"
import { REVISE_SCENE_SYSTEM_PROMPT } from "./prompts.js"

export type ReviseSceneInput = {
  /** The current, already-valid scene graph. */
  graph: SceneGraph
  /** The user's follow-up request (Korean or English). */
  utterance: string
  /** Overrides the default model — tests inject a mock model here. */
  model?: LanguageModel
  /** Forwarded to `WorkflowAgent.stream()` for live token streaming, when the caller has one. */
  writable?: WritableStream<ModelCallStreamPart>
}

export type ReviseSceneSuccess = {
  ok: true
  graph: SceneGraph
  /** The ops the model emitted and that were actually applied — echoed back so the caller can log/version `origin: { kind: "revise", ops }` (§5). */
  appliedOps: PatchOp[]
  clampReports: ClampReport[]
}

export type ReviseSceneFailure = { ok: false } & AgentFailure

export type ReviseSceneResult = ReviseSceneSuccess | ReviseSceneFailure

function describeGraphForPrompt(graph: SceneGraph): string {
  // The model needs real ids to target (shots/actors/beats/props) — passing
  // the graph itself (not a paraphrase) is the only way it can reference
  // them correctly. This is context, not something the model echoes back:
  // its output schema has no field a graph could even fit into.
  return JSON.stringify(graph)
}

/**
 * Runs `revise_scene`: utterance + current graph -> `PatchOp[]` (model) ->
 * `applyPatch()` (deterministic). No repair pass — see file header.
 */
export async function reviseScene(input: ReviseSceneInput): Promise<ReviseSceneResult> {
  const model = input.model ?? getDefaultModel()
  const agent = new WorkflowAgent({
    model,
    instructions: REVISE_SCENE_SYSTEM_PROMPT,
  })

  const prompt =
    `Current scene graph (JSON):\n${describeGraphForPrompt(input.graph)}\n\n` +
    `User request: ${input.utterance}`

  let ops: PatchOp[]
  try {
    const result = await agent.stream({
      prompt,
      output: Output.object({ schema: ReviseSceneOutputSchema }),
      writable: input.writable,
    })
    ops = result.output.ops
  } catch (error) {
    return {
      ok: false,
      ...toAgentFailure(
        "structured_output_failed",
        error instanceof Error ? error.message : String(error)
      ),
    }
  }

  const patched = applyPatch(input.graph, ops)
  if (!patched.ok) {
    return { ok: false, ...toAgentFailure(patched.reason, patched.message, patched.issues) }
  }

  return {
    ok: true,
    graph: patched.graph,
    appliedOps: ops,
    clampReports: patched.clampReports,
  }
}

/**
 * `revise_scene` as an `ai` SDK `Tool` — see `plan-scene.ts`'s
 * `planSceneTool` doc comment for the `'use step'` rationale, which
 * applies identically here.
 */
export const reviseSceneTool: Tool<
  { graph: SceneGraph; utterance: string },
  ReviseSceneResult
> = tool({
  description:
    "Revise the current previz scene graph based on a natural-language follow-up request " +
    "(camera, blocking, or timing changes). Applies only the minimal patch needed and " +
    "never regenerates the whole scene.",
  inputSchema: z.object({
    graph: SceneGraphSchema,
    utterance: z.string().min(1),
  }),
  execute: async ({ graph, utterance }) => {
    "use step"
    return reviseScene({ graph, utterance })
  },
})
