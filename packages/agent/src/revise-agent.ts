/**
 * `reviseSceneAgentic` — the tool-calling revision loop (`04-agent.md` §2's
 * observation tools, made reachable).
 *
 * ## What changed versus `revise-scene.ts`
 *
 * `reviseScene` is a single structured-output call: the whole graph goes into
 * the prompt, the model emits one `PatchOp[]`, deterministic code applies it,
 * done. It cannot see the result of its own edit — the blindness that let the
 * v0.1 camera defect through — and it re-sends the entire scene on every
 * turn, so nothing about the request is cacheable.
 *
 * This module keeps every structural guarantee and adds the loop:
 *
 * | | single-shot | agentic |
 * | --- | --- | --- |
 * | graph reaches the model | prompt prefix | `read_graph` tool result |
 * | cacheable prefix | none (prefix changes every turn) | system + tool defs |
 * | sees its own result | no | yes (`apply_ops` returns framing) |
 * | can correct a rejected batch | no | yes (failure is a tool result) |
 * | can emit a whole graph | no | no (`apply_ops` takes `PatchOp[]` only) |
 * | batch atomicity | one batch | per batch, unchanged |
 *
 * ## The cost it trades against
 *
 * A loop is more model round-trips than one call, and `F-PS-002`'s first
 * preview budget (P50 90s) is what that spends. `MAX_STEPS` is the ceiling —
 * deliberately small. A typical revision should be read -> apply -> reply
 * (3 steps); the extra headroom exists for one observe-and-correct cycle, not
 * for open-ended exploration.
 *
 * ## Failure handling
 *
 * A failed `apply_ops` is *not* a failed revision — the model gets the reason
 * as a tool result and can retry, which is the whole point of the loop. The
 * revision fails only if nothing was ever applied and the model did not
 * decline, in which case the graph is returned untouched (`applyPatch` has
 * already rolled back each rejected batch individually).
 */

import { WorkflowAgent, type ModelCallStreamPart } from "@ai-sdk/workflow"
import { stepCountIs, type LanguageModel } from "ai"
import type { ClampReport, PatchOp, SceneGraph } from "@previz/scene-graph"

import { getDefaultModel } from "./model"
import { REVISE_AGENT_SYSTEM_PROMPT } from "./prompts"
import { toAgentFailure, type AgentFailure } from "./reason-codes"
import { createSceneSession, type SessionResult } from "./session"

/**
 * Maximum model steps in one revision. read_graph -> apply_ops -> reply is 3;
 * this allows one observe-and-correct cycle on top, and stops runaway loops
 * from eating the first-preview latency budget.
 */
export const MAX_STEPS = 8

/**
 * Token accounting for one revision loop. `cachedInputTokens` is the metric
 * this architecture exists for — see `session.ts`'s header.
 */
export type LoopUsage = {
  inputTokens: number
  outputTokens: number
  /** Input tokens served from the prompt cache — the metric this design exists for. */
  cacheReadTokens: number
  /** Input tokens written into the cache (the first turn pays this). */
  cacheWriteTokens: number
  stepCount: number
}

export type ReviseSceneAgenticInput = {
  /** The current, already-valid scene graph. Never sent to the model directly — it must call `read_graph`. */
  graph: SceneGraph
  /** The user's follow-up request (Korean or English). */
  utterance: string
  /** Overrides the default model — tests inject a mock model here. */
  model?: LanguageModel
  /** Forwarded to `WorkflowAgent.stream()` for live token streaming, when the caller has one. */
  writable?: WritableStream<ModelCallStreamPart>
  /** Overrides the step ceiling. Tests use this; production should not. */
  maxSteps?: number
}

export type ReviseSceneAgenticSuccess = {
  ok: true
  graph: SceneGraph
  /** Every op actually applied, across every batch — what the caller versions as `origin: { kind: "revise", ops }`. */
  appliedOps: PatchOp[]
  clampReports: ClampReport[]
  /** The model's closing sentence, for the Studio chat. Empty if it never wrote one. */
  message: string
  /** Loop telemetry — how many batches landed, how many were rejected and retried. */
  steps: Pick<SessionResult, "appliedBatchCount" | "rejectedBatchCount">
  usage: LoopUsage
}

export type ReviseSceneAgenticFailure = { ok: false } & AgentFailure

export type ReviseSceneAgenticResult =
  | ReviseSceneAgenticSuccess
  | ReviseSceneAgenticFailure

export async function reviseSceneAgentic(
  input: ReviseSceneAgenticInput
): Promise<ReviseSceneAgenticResult> {
  const session = createSceneSession(input.graph)

  const agent = new WorkflowAgent({
    model: input.model ?? getDefaultModel(),
    instructions: REVISE_AGENT_SYSTEM_PROMPT,
    tools: session.tools,
  })

  let text = ""
  let usage: LoopUsage = {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    stepCount: 0,
  }
  try {
    // The prompt is the utterance and nothing else. Everything the model needs
    // about the scene it must fetch with `read_graph` — that is what keeps the
    // system-prompt + tool-definition prefix identical across turns, and so
    // cacheable. Putting the graph here would undo it.
    const result = await agent.stream({
      prompt: input.utterance,
      stopWhen: stepCountIs(input.maxSteps ?? MAX_STEPS),
      writable: input.writable,
    })
    // `WorkflowAgentStreamResult` has no `.text` — the closing sentence is the
    // last step's text (every earlier step ends in a tool call, not prose).
    text = result.steps.at(-1)?.text ?? ""
    // `totalUsage` aggregates only `inputTokens`/`outputTokens`/`totalTokens`
    // — it drops `inputTokenDetails` (verified against the installed SDK), and
    // the cache counters live only there. So they are summed per step here
    // rather than read off the total.
    //
    // These are what tell us whether the stable prefix is actually being
    // served from cache. If `cacheReadTokens` stays 0 across repeated turns,
    // the prefix is drifting — something request-specific has leaked into the
    // system prompt or the tool definitions.
    let cacheReadTokens = 0
    let cacheWriteTokens = 0
    for (const step of result.steps) {
      cacheReadTokens += step.usage.inputTokenDetails?.cacheReadTokens ?? 0
      cacheWriteTokens += step.usage.inputTokenDetails?.cacheWriteTokens ?? 0
    }
    usage = {
      inputTokens: result.totalUsage.inputTokens ?? 0,
      outputTokens: result.totalUsage.outputTokens ?? 0,
      cacheReadTokens,
      cacheWriteTokens,
      stepCount: result.steps.length,
    }
  } catch (error) {
    return {
      ok: false,
      ...toAgentFailure(
        "structured_output_failed",
        error instanceof Error ? error.message : String(error)
      ),
    }
  }

  const state = session.getResult()

  if (state.decline) {
    return {
      ok: false,
      ...toAgentFailure(
        state.decline.reasonCode,
        `model declined the revision (reasonCode=${state.decline.reasonCode}): ${state.decline.userMessage}`,
        undefined,
        state.decline.userMessage
      ),
    }
  }

  if (state.appliedBatchCount === 0) {
    // Nothing applied and no decline: the loop ended without committing to
    // anything. `01-scene-graph.md` §6 forbids ending on a silent no-op, so
    // this is reported as ambiguous rather than returned as a success with an
    // unchanged graph.
    return {
      ok: false,
      ...toAgentFailure(
        "ambiguous_revision",
        `loop ended without applying any ops (rejectedBatchCount=${state.rejectedBatchCount})`
      ),
    }
  }

  return {
    ok: true,
    graph: state.graph,
    appliedOps: state.appliedOps,
    clampReports: state.clampReports,
    message: text,
    steps: {
      appliedBatchCount: state.appliedBatchCount,
      rejectedBatchCount: state.rejectedBatchCount,
    },
    usage,
  }
}
