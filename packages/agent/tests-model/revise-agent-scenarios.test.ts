/**
 * The same revision scenarios as `revise-scene-revision-scenarios.test.ts`,
 * but driven through the **agentic loop** (`reviseSceneAgentic`) instead of
 * the single-shot structured-output path (`reviseScene`).
 *
 * ## Why a second harness rather than a replacement
 *
 * `F-PS-005`'s release gate is "revision 성공률 80% 이상", and which code path
 * ships decides whether that gate is met. Measured on
 * `deepseek/deepseek-v4-flash-0731` (2026-08-07), the single-shot path scored
 * 5/8 — and all three failures were the same thing:
 *
 *     structured_output_failed: No object generated: response did not match schema.
 *
 * Notably RM-01 is "카메라를 좀 더 가까이", the exact request the agentic smoke
 * (`revise-agent-live.test.ts` LIVE-01) handled correctly, including a
 * self-correcting second batch. That points at the structured-output
 * mechanism rather than the model's understanding — the gateway entry for
 * this model advertises `tool-use` and says nothing about JSON-schema
 * support.
 *
 * Running both harnesses over one fixed scenario set turns "tool calling
 * seems more robust" into a number. The judges are shared verbatim from
 * `tests/support/revision-scenarios.ts` — `ReviseSceneAgenticResult` is a
 * structural superset of `ReviseSceneResult`, so neither path gets a
 * different bar.
 */

import { describe, expect, it } from "vitest"
import { reviseSceneAgentic } from "../src/revise-agent"
import { resolveModelId } from "../src/model"
import { REVISION_CASES, type CaseJudgment } from "../tests/support/revision-scenarios"

function readEnvVar(name: string): string | undefined {
  const runtime = globalThis as { process?: { env?: Record<string, string | undefined> } }
  return runtime.process?.env?.[name]
}

const HAS_API_KEY = Boolean(
  readEnvVar("AI_GATEWAY_API_KEY") ?? readEnvVar("VERCEL_OIDC_TOKEN")
)

describe.skipIf(!HAS_API_KEY)(
  "revision scenarios via the agentic loop (F-PS-005, real model)",
  () => {
    const results = new Map<string, CaseJudgment>()

    it.each(REVISION_CASES)("$id · $label", async ({ utterance, graph, judge, id }) => {
      const input = graph()
      const result = await reviseSceneAgentic({ graph: input, utterance })
      const judgment = judge(input, result)
      results.set(id, judgment)

      console.log(
        `[agentic ${id}] pass=${judgment.pass}` +
          (result.ok
            ? ` batches=${result.steps.appliedBatchCount}/${result.steps.rejectedBatchCount}rej` +
              ` steps=${result.usage.stepCount}` +
              ` cacheRead=${result.usage.cacheReadTokens}/${result.usage.inputTokens}` +
              ` ops=${result.appliedOps.map((o) => o.op).join(",")}`
            : ` reasonCode=${result.reasonCode}`)
      )

      expect(judgment.detail).toBeTruthy()
      expect(judgment.pass, judgment.detail).toBe(true)
    })

    it("prints the agentic pass count against the >= 80% release gate", () => {
      if (results.size < REVISION_CASES.length) return

      const passCount = [...results.values()].filter((r) => r.pass).length
      const pct = Math.round((passCount / REVISION_CASES.length) * 100)
      console.log(
        `\nRevision scenarios via agentic loop — ${passCount}/${REVISION_CASES.length} (${pct}%) ` +
          `· model=${resolveModelId()} · release gate: >= 80%\n` +
          [...results.entries()].map(([id, r]) => `  ${id}: ${r.detail}`).join("\n")
      )
    })
  }
)
