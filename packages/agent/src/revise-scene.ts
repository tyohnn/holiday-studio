/**
 * `revise_scene` (`04-agent.md` §2): current `SceneGraph` + user utterance
 * -> **`PatchOp[]` or a decline** -> `applyPatch()`. The model is
 * structurally prevented from emitting a whole graph either way —
 * `ReviseSceneOutputSchema` (`patch-schema.ts`) is a discriminated union on
 * `kind`, and neither the `"ops"` branch (`PatchOp[]`) nor the `"decline"`
 * branch (`reasonCode` + `userMessage`) has a field a full `SceneGraph`
 * could fit into.
 *
 * The decline branch exists because `ops.min(1)` alone left the model no
 * way to say "I can't do this" — every request, however out-of-scope or
 * ambiguous, had to become *some* op (`04-agent.md` §2's "거절 채널이 왜
 * 필요한가"). A decline maps to the same `AgentFailure` shape every other
 * `revise_scene` failure uses (`reason-codes.ts`), so callers handle it
 * exactly like a validation/dangling-reference failure: roll back to the
 * existing graph, no version-producing side effect, show `userMessage`.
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
import { ReviseSceneOutputSchema, type ReviseSceneOutput } from "./patch-schema"
import { getDefaultModel } from "./model"
import { toAgentFailure, type AgentFailure } from "./reason-codes"
import { REVISE_SCENE_SYSTEM_PROMPT } from "./prompts"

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

  let output: ReviseSceneOutput | undefined
  try {
    const result = await agent.stream({
      prompt,
      output: Output.object({ schema: ReviseSceneOutputSchema }),
      writable: input.writable,
    })
    output = result.output
  } catch (error) {
    return {
      ok: false,
      ...toAgentFailure(
        "structured_output_failed",
        error instanceof Error ? error.message : String(error)
      ),
    }
  }

  // `output` is typed as always-present but is not: an **empty** completion
  // resolves `stream()` successfully and leaves it `undefined`. Verified
  // against the installed SDK — whitespace, prose, a bare array and truncated
  // JSON all throw ("No object generated: …") and land in the catch above;
  // only a zero-length response slips through here.
  //
  // Found by a live run (`deepseek/deepseek-v4-flash-0731`, RM-06), where
  // reading `output.kind` unguarded threw `TypeError: Cannot read properties
  // of undefined`. A thrown TypeError is the one outcome `01-scene-graph.md`
  // §6 rules out entirely: the caller gets an exception instead of a reason
  // code and a Korean sentence, so the Studio shows a dead screen rather than
  // an explanation.
  if (output === undefined) {
    return {
      ok: false,
      ...toAgentFailure(
        "structured_output_failed",
        "model returned an empty completion — no structured output was produced"
      ),
    }
  }

  if (output.kind === "decline") {
    // No `applyPatch` call, so no version-producing side effect — the
    // existing graph is untouched and returned by neither branch (see this
    // file's header, "roll back to the existing graph").
    return {
      ok: false,
      ...toAgentFailure(
        output.reasonCode,
        `model declined the revision (reasonCode=${output.reasonCode}): ${output.userMessage}`,
        undefined,
        output.userMessage
      ),
    }
  }

  const ops: PatchOp[] = output.ops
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
