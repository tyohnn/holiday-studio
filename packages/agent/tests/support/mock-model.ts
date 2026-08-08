/**
 * Test-only helpers for driving `WorkflowAgent` with a fake model — no
 * network, no API key (`04-agent.md` §7's "결정론 층"). Built directly on
 * `ai/test`'s `MockLanguageModelV4` + `convertArrayToReadableStream`
 * (the AI SDK's own mock-model utilities) rather than hitting a real
 * provider.
 *
 * Deliberately does not import from `@ai-sdk/provider` directly — it's a
 * transitive dependency reachable only through `ai`/`@ai-sdk/workflow`,
 * and this package's dependency set is fixed by the task (no `pnpm add`).
 * Structural typing against `MockLanguageModelV4`'s own declared
 * constructor type (pulled in automatically via the `ai/test` import) is
 * enough to typecheck the stream parts below without a direct import.
 */

import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test"

const USAGE = {
  inputTokens: { total: 10, noCache: 10, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 10, text: 10, reasoning: undefined },
}

function textStreamParts(text: string) {
  return [
    { type: "stream-start" as const, warnings: [] },
    { type: "text-start" as const, id: "t1" },
    { type: "text-delta" as const, id: "t1", delta: text },
    { type: "text-end" as const, id: "t1" },
    {
      type: "finish" as const,
      usage: USAGE,
      finishReason: { unified: "stop" as const, raw: "stop" },
    },
  ]
}

/** A response the mock model should emit verbatim as raw text (for non-JSON / malformed-output tests) instead of JSON-stringifying it. */
export type RawText = { rawText: string }

function isRawText(value: unknown): value is RawText {
  return typeof value === "object" && value !== null && "rawText" in value
}

/**
 * A `MockLanguageModelV4` whose successive `doStream` calls emit the given
 * `responses` in order (JSON-stringified unless wrapped in `{ rawText }`),
 * one per call — e.g. `[draftA, draftB]` drives a first attempt that
 * returns `draftA` and a repair attempt that returns `draftB`.
 */
export function createJsonStreamModel(responses: (unknown | RawText)[]): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doStream: responses.map((response) => ({
      stream: convertArrayToReadableStream(
        textStreamParts(isRawText(response) ? response.rawText : JSON.stringify(response))
      ),
    })),
  })
}

// ---------------------------------------------------------------------------
// Tool-calling mock (for the agentic revision loop, `revise-agent.ts`)
// ---------------------------------------------------------------------------

/** One step the mock model should produce: a batch of tool calls, or a closing text answer. */
export type MockStep =
  | { kind: "tool-calls"; calls: { toolName: string; input: unknown }[] }
  | { kind: "text"; text: string }

/**
 * Usage the mock reports per step. Mirrors the provider-level shape
 * (`inputTokens.cacheRead`), which `ai` maps onto
 * `LanguageModelUsage.inputTokenDetails.cacheReadTokens` — so a test can
 * assert `reviseSceneAgentic` surfaces cache accounting correctly without a
 * network call.
 */
export type MockUsage = { cacheRead?: number; cacheWrite?: number }

function finishPart(step: MockStep, usage: MockUsage) {
  return {
    type: "finish" as const,
    usage: {
      inputTokens: {
        total: 100,
        noCache: 100 - (usage.cacheRead ?? 0),
        cacheRead: usage.cacheRead,
        cacheWrite: usage.cacheWrite,
      },
      outputTokens: { total: 10, text: 10, reasoning: undefined },
    },
    finishReason:
      step.kind === "tool-calls"
        ? { unified: "tool-calls" as const, raw: "tool_calls" }
        : { unified: "stop" as const, raw: "stop" },
  }
}

/**
 * Split from `toolCallParts` rather than branching inside one function: a
 * single function returning either shape makes TypeScript unify two unrelated
 * part unions, and the discriminated `type` field stops narrowing. Two
 * functions each infer their own array type cleanly.
 */
function textParts(step: Extract<MockStep, { kind: "text" }>, index: number, usage: MockUsage) {
  return [
    { type: "stream-start" as const, warnings: [] },
    { type: "text-start" as const, id: `t${index}` },
    { type: "text-delta" as const, id: `t${index}`, delta: step.text },
    { type: "text-end" as const, id: `t${index}` },
    finishPart(step, usage),
  ]
}

function toolCallParts(
  step: Extract<MockStep, { kind: "tool-calls" }>,
  index: number,
  usage: MockUsage
) {
  return [
    { type: "stream-start" as const, warnings: [] },
    ...step.calls.map((call, i) => ({
      type: "tool-call" as const,
      toolCallId: `call-${index}-${i}`,
      toolName: call.toolName,
      input: JSON.stringify(call.input),
    })),
    finishPart(step, usage),
  ]
}

/**
 * A `MockLanguageModelV4` that drives a tool-calling loop: each entry in
 * `steps` is one model turn, in order. Use it to script exactly which tools
 * the agent "decides" to call, so the loop's own behavior (state threading,
 * retry after a rejected batch, decline handling) is tested deterministically.
 */
export function createToolCallModel(
  steps: MockStep[],
  usage: MockUsage = {}
): MockLanguageModelV4 {
  return new MockLanguageModelV4({
    doStream: steps.map((step, index) =>
      step.kind === "text"
        ? { stream: convertArrayToReadableStream(textParts(step, index, usage)) }
        : { stream: convertArrayToReadableStream(toolCallParts(step, index, usage)) }
    ),
  })
}
