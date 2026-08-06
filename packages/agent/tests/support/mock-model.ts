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
