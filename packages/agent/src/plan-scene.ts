/**
 * `plan_scene` (`04-agent.md` §2): prompt -> `SceneDraft` (structured
 * output) -> `materialize()` -> `clamp()` (inside `materialize`) ->
 * `validate()` (also inside `materialize`), with exactly one repair pass on
 * failure (§3).
 *
 * The repair pass feeds the model its own previous draft plus the raw
 * `ValidationIssue[]` (never a prose summary — `invariant`/`path`/`message`
 * are what the model can act on) and instructs it to fix that draft, not
 * restart from the prompt. A second failure stops immediately with a
 * reason code; there is no third attempt (§3, P50 90s budget).
 *
 * `materialize()`'s `dangling_reference` failures (a `DraftActorRef`/`Ref`
 * that doesn't resolve) happen *before* `validate()` ever runs, so they
 * carry a message but no `ValidationIssue[]`. `04-agent.md` §3 only
 * describes the repair pass in terms of `validate()` failures, but nothing
 * in the spec says dangling-reference draft errors are unrepairable, and
 * withholding the repair pass from a bug the model could plausibly fix
 * (pick a real actor/prop name) would waste the one repair attempt users
 * are guaranteed. So this implementation repairs on *either* failure kind,
 * always within the same "exactly one repair pass" budget — flagged here
 * and in the report as a §3 gap this implementation resolved by extension,
 * not literal reading.
 */

import { WorkflowAgent, Output, type ModelCallStreamPart } from "@ai-sdk/workflow"
import { tool, type LanguageModel, type ModelMessage, type Tool } from "ai"
import { z } from "zod"
import {
  SceneDraftSchema,
  materialize,
  type SceneDraft,
  type SceneGraph,
  type ClampReport,
  type ValidationIssue,
} from "@previz/scene-graph"
import { getDefaultModel } from "./model.js"
import { toAgentFailure, type AgentFailure } from "./reason-codes.js"
import { PLAN_SCENE_SYSTEM_PROMPT } from "./prompts.js"

export type PlanSceneInput = {
  /** The user's raw scene prompt (Korean or English, D-07). */
  prompt: string
  /**
   * The graph snapshot id to materialize with (`materialize()`'s `id`
   * param — "버전마다 새로 발급", caller-supplied for the same purity
   * reason `materialize`/`createVersion` already document: id generation
   * is the caller's concern, not this package's).
   */
  graphId: string
  /** Overrides the default model (env-configured Anthropic model) — tests inject a mock model here. */
  model?: LanguageModel
  /** Forwarded to `WorkflowAgent.stream()` for live token streaming to the Studio chat, when the caller has one (see report re: `getWritable()`). */
  writable?: WritableStream<ModelCallStreamPart>
}

export type PlanSceneSuccess = {
  ok: true
  graph: SceneGraph
  /** D-08 / P-09: any silent reduction is a release-gate FAIL, so every clamp is surfaced here. */
  clampReports: ClampReport[]
  /** Whether the repair pass (§3) was needed. Feeds the `repair rate` metric §3 asks the caller to track. */
  repaired: boolean
}

export type PlanSceneFailure = { ok: false } & AgentFailure

export type PlanSceneResult = PlanSceneSuccess | PlanSceneFailure

type DraftAttempt = { ok: true; draft: SceneDraft } | { ok: false; message: string }

async function requestDraft(
  agent: WorkflowAgent,
  requestOptions: { prompt: string } | { messages: ModelMessage[] },
  writable: WritableStream<ModelCallStreamPart> | undefined
): Promise<DraftAttempt> {
  try {
    const result =
      "prompt" in requestOptions
        ? await agent.stream({
            prompt: requestOptions.prompt,
            output: Output.object({ schema: SceneDraftSchema }),
            writable,
          })
        : await agent.stream({
            messages: requestOptions.messages,
            output: Output.object({ schema: SceneDraftSchema }),
            writable,
          })
    return { ok: true, draft: result.output }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    }
  }
}

/** Builds the repair-turn messages: original prompt, the model's previous (invalid) draft, then the raw issues/message and an instruction to fix — not restart. */
function buildRepairMessages(
  prompt: string,
  previousDraft: SceneDraft,
  failure: { message: string; issues?: ValidationIssue[] }
): ModelMessage[] {
  const feedback = failure.issues
    ? JSON.stringify(failure.issues)
    : JSON.stringify({ message: failure.message })

  return [
    { role: "user", content: prompt },
    { role: "assistant", content: JSON.stringify(previousDraft) },
    {
      role: "user",
      content:
        "Your previous SceneDraft output failed validation. Here are the raw issues " +
        "(JSON array of { code, invariant, path, message }, or a single { message } " +
        "if there were no structured issues):\n" +
        feedback +
        "\n\nFix your previous draft to resolve these issues. Do not start over — keep " +
        "everything from your previous draft that the issues above don't mention.",
    },
  ]
}

/**
 * Runs the full `plan_scene` pipeline: draft -> materialize -> (repair once
 * on failure) -> materialize again -> final result.
 */
export async function planScene(input: PlanSceneInput): Promise<PlanSceneResult> {
  const model = input.model ?? getDefaultModel()
  const agent = new WorkflowAgent({
    model,
    instructions: PLAN_SCENE_SYSTEM_PROMPT,
  })

  const firstAttempt = await requestDraft(agent, { prompt: input.prompt }, input.writable)
  if (!firstAttempt.ok) {
    return { ok: false, ...toAgentFailure("structured_output_failed", firstAttempt.message) }
  }

  const firstMaterialize = materialize(firstAttempt.draft, {
    id: input.graphId,
    sourcePrompt: input.prompt,
  })
  if (firstMaterialize.ok) {
    return {
      ok: true,
      graph: firstMaterialize.graph,
      clampReports: firstMaterialize.reports,
      repaired: false,
    }
  }

  // --- Exactly one repair pass (§3) --------------------------------------
  const repairMessages = buildRepairMessages(input.prompt, firstAttempt.draft, firstMaterialize)
  const secondAttempt = await requestDraft(agent, { messages: repairMessages }, input.writable)
  if (!secondAttempt.ok) {
    return { ok: false, ...toAgentFailure("structured_output_failed", secondAttempt.message) }
  }

  const secondMaterialize = materialize(secondAttempt.draft, {
    id: input.graphId,
    sourcePrompt: input.prompt,
  })
  if (secondMaterialize.ok) {
    return {
      ok: true,
      graph: secondMaterialize.graph,
      clampReports: secondMaterialize.reports,
      repaired: true,
    }
  }

  // Second failure: stop, no third attempt (§3).
  return {
    ok: false,
    ...toAgentFailure(
      secondMaterialize.reason,
      secondMaterialize.message,
      secondMaterialize.issues
    ),
  }
}

/**
 * `plan_scene` as an `ai` SDK `Tool`, for wiring into a higher-level
 * `WorkflowAgent`'s `tools` map in `apps/web` (`04-agent.md` §2's "툴
 * 두 개"). `execute` is marked `'use step'` per ADR-PS-001 so the Workflow
 * DevKit compiler turns this call into a durable step when it's bundled
 * inside an app that has the DevKit's Next.js plugin configured — see the
 * report for exactly what `apps/web` needs to add for that to take effect.
 */
export const planSceneTool: Tool<
  { prompt: string; graphId: string },
  PlanSceneResult
> = tool({
  description:
    "Generate a new previz scene graph from a natural-language scene prompt (Korean or English). " +
    "Returns a valid, playable scene or a reason code with a user-facing explanation.",
  inputSchema: z.object({
    prompt: z.string().min(1),
    graphId: z.string().min(1),
  }),
  execute: async ({ prompt, graphId }) => {
    "use step"
    return planScene({ prompt, graphId })
  },
})
