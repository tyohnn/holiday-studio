/**
 * `plan_scene` (`04-agent.md` §2): prompt -> `SceneDraft` (tool calling) ->
 * `materialize()` -> `clamp()` (inside `materialize`) -> `validate()` (also
 * inside `materialize`), with exactly one repair pass on failure (§3).
 *
 * ## Why tool calling, not structured output
 *
 * This used to drive the model with `agent.stream({ output:
 * Output.object({ schema: SceneDraftSchema }) })` — a JSON-schema response
 * format. Measured against two different real providers
 * (`deepseek/deepseek-v4-flash-0731` and `anthropic/claude-sonnet-5`), that
 * path failed essentially always: `structured_output_failed: No object
 * generated: response did not match schema`, with the model emitting field
 * names that are not even in the schema (`duration` instead of
 * `durationSec`, `position` instead of `groundPosition`) — proof the
 * JSON-schema constraint was never actually enforced through this stack, not
 * just a model that guessed wrong under real constrained decoding.
 *
 * `reviseSceneAgentic` (`revise-agent.ts` + `session.ts`) hits the same
 * models with tool calling instead and measures 7/7. So `plan_scene` now
 * follows the same shape: a single tool, `emit_scene_draft`, whose
 * `inputSchema` **is** `SceneDraftSchema` — the draft is enforced as
 * tool-call arguments (a structured field the provider fills in directly),
 * not as free text the model has to shape into a fence-free JSON blob. See
 * `requestDraft` below; it mirrors `session.ts`'s closure pattern (a tool
 * whose `execute` writes into turn-scoped state, read back after the stream
 * resolves) at the scale of one tool instead of four.
 *
 * ## The repair pass covers both failure kinds
 *
 * The repair pass feeds the model its own previous draft plus the raw
 * `ValidationIssue[]` (never a prose summary — `invariant`/`path`/`message`
 * are what the model can act on) and instructs it to fix that draft, not
 * restart from the prompt. When there is no previous draft to show (the
 * first attempt never produced one at all — an empty completion, or a tool
 * call whose input failed `SceneDraftSchema` validation before `execute`
 * ever ran), the repair turn instead just retries the same prompt with an
 * explicit instruction to call `emit_scene_draft`. Either way it is exactly
 * one repair pass, never a third attempt (§3, P50 90s budget).
 *
 * A previous version of this file returned `structured_output_failed`
 * immediately when the *first* attempt produced no usable draft, skipping
 * the repair pass entirely — repair only ran when parsing succeeded and
 * `materialize()` failed. That was a bug: a draft that failed to
 * parse/validate got zero retries, even though the file header already
 * claimed repair covers "either failure kind." `planScene` below makes that
 * true — both failure kinds funnel into the same single repair turn.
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

import { WorkflowAgent, type ModelCallStreamPart } from "@ai-sdk/workflow"
import {
  hasToolCall,
  stepCountIs,
  tool,
  type LanguageModel,
  type ModelMessage,
  type Tool,
} from "ai"
import { z } from "zod"
import {
  SceneDraftSchema,
  materialize,
  type SceneDraft,
  type SceneGraph,
  type ClampReport,
  type ValidationIssue,
} from "@previz/scene-graph"
import { getDefaultModel } from "./model"
import { toAgentFailure, type AgentFailure } from "./reason-codes"
import { PLAN_SCENE_SYSTEM_PROMPT } from "./prompts"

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

/**
 * Model steps allowed per draft request. `emit_scene_draft` is the only
 * tool, so the normal case is one step (call it, done). The extra headroom
 * exists for a single self-correction: if a tool call's input fails
 * `SceneDraftSchema` validation, the model sees that as a tool error and
 * gets one chance to call `emit_scene_draft` again with fixed arguments,
 * still inside the same `requestDraft` turn — this is independent of, and
 * smaller than, `planScene`'s own one-repair-pass budget (§3), which covers
 * `materialize()`/`validate()` failures across a whole new model turn.
 */
const DRAFT_REQUEST_MAX_STEPS = 3

/**
 * Builds a fresh tool session for one draft-request turn and drives a
 * `WorkflowAgent` whose only tool is `emit_scene_draft`. Mirrors
 * `session.ts`'s pattern — a closure the tool's `execute` writes into, read
 * back after the stream resolves — at the scale of one tool instead of four.
 *
 * A fresh `WorkflowAgent` (and so a fresh closure) is built on every call
 * rather than shared across the first attempt and the repair pass: tools are
 * fixed at `WorkflowAgent` construction (no per-`stream()` override), and the
 * two draft requests must not leak captured state into each other.
 */
async function requestDraft(
  model: LanguageModel,
  requestOptions: { prompt: string } | { messages: ModelMessage[] },
  writable: WritableStream<ModelCallStreamPart> | undefined
): Promise<DraftAttempt> {
  let draft: SceneDraft | undefined

  const emit_scene_draft = tool({
    description:
      "Emit the SceneDraft you planned for this scene. Call this exactly once, with the " +
      "complete draft as your entire response — no prose before or after, and no other tool.",
    inputSchema: SceneDraftSchema,
    execute: async (input): Promise<{ acknowledged: true }> => {
      "use step"
      // Parse rather than assign: the AI SDK hands `execute` the *validated*
      // tool input, not the schema's *transformed* output, so zod
      // `.default()`s never ran on it. `SceneDraftSchema` defaults `props`
      // (and each shot's `beats`) to `[]`, and `materialize()` relies on
      // those being real arrays — a draft that legitimately omits `props`
      // otherwise reached `materializeProps` as `undefined` and threw
      // `Cannot read properties of undefined (reading 'map')`. Found by the
      // real-model gate run (P-04); see the regression test in
      // `tests/plan-scene.test.ts`.
      draft = SceneDraftSchema.parse(input)
      return { acknowledged: true }
    },
  })

  const agent = new WorkflowAgent({
    model,
    instructions: PLAN_SCENE_SYSTEM_PROMPT,
    tools: { emit_scene_draft },
  })

  const stopWhen = [hasToolCall("emit_scene_draft"), stepCountIs(DRAFT_REQUEST_MAX_STEPS)]

  try {
    if ("prompt" in requestOptions) {
      await agent.stream({ prompt: requestOptions.prompt, stopWhen, writable })
    } else {
      await agent.stream({ messages: requestOptions.messages, stopWhen, writable })
    }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    }
  }

  // Two distinct roads land here with `draft` still `undefined`: the model
  // never called `emit_scene_draft` at all (finished with plain text), or it
  // called the tool but the input failed `SceneDraftSchema` validation before
  // `execute` ever ran (`hasToolCall` matches on tool *name*, not on whether
  // the call's input validated). Both are "no usable draft" — the repair turn
  // gives the same "produce something parseable" instruction either way, so
  // they don't need to be distinguished here.
  if (draft === undefined) {
    return {
      ok: false,
      message: "model did not produce a usable SceneDraft via emit_scene_draft",
    }
  }
  return { ok: true, draft }
}

/** Repair-turn messages when a draft was produced but `materialize()` rejected it: echo the previous draft plus the raw failure so the model fixes it in place. */
function buildRepairMessagesFromMaterializeFailure(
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
        "everything from your previous draft that the issues above don't mention. Call " +
        "emit_scene_draft again with the corrected draft.",
    },
  ]
}

/** Repair-turn messages when the first attempt produced no usable draft at all — there is no previous draft to echo back, so this just re-states the prompt with an explicit instruction to call the tool. */
function buildRepairMessagesFromAttemptFailure(
  prompt: string,
  failureMessage: string
): ModelMessage[] {
  return [
    { role: "user", content: prompt },
    {
      role: "user",
      content:
        `Your previous response did not produce a usable SceneDraft (${failureMessage}). ` +
        "Call emit_scene_draft exactly once with a complete draft for the scene described " +
        "above — do not respond with anything else.",
    },
  ]
}

/**
 * Runs the full `plan_scene` pipeline: draft -> materialize -> (repair once
 * on failure, whichever kind — see file header) -> materialize again -> final
 * result.
 */
export async function planScene(input: PlanSceneInput): Promise<PlanSceneResult> {
  const model = input.model ?? getDefaultModel()

  const firstAttempt = await requestDraft(model, { prompt: input.prompt }, input.writable)

  let repairMessages: ModelMessage[]
  if (firstAttempt.ok) {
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
    repairMessages = buildRepairMessagesFromMaterializeFailure(
      input.prompt,
      firstAttempt.draft,
      firstMaterialize
    )
  } else {
    // Bug fix (see file header): this used to `return` here with zero
    // retries. Now a first attempt with no usable draft gets the same one
    // repair pass a materialize()/validate() failure gets.
    repairMessages = buildRepairMessagesFromAttemptFailure(input.prompt, firstAttempt.message)
  }

  // --- Exactly one repair pass (§3), covering either failure kind --------
  const secondAttempt = await requestDraft(model, { messages: repairMessages }, input.writable)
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
