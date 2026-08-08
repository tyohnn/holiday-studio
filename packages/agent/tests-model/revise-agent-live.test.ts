/**
 * Live smoke of the agentic revision loop (`revise-agent.ts`) against a real
 * model through the Vercel AI Gateway.
 *
 * This is the model layer (D-10): slow, costs money, not deterministic. It
 * skips itself when no gateway credential is configured, so the default CI
 * `test` task never depends on it.
 *
 * What it is actually here to answer — none of which a mock can:
 *  1. Does the model use the tools at all, given that it is never shown the
 *     scene? (`read_graph` first, then `apply_ops`.)
 *  2. Does the configured model produce *valid* `PatchOp[]` through tool
 *     calling? `F-PS-002`/`F-PS-005`'s pass rates are model-specific, and
 *     the gateway entry for the default model advertises `tool-use` but says
 *     nothing about JSON-schema support.
 *  3. Does the stable prefix actually get served from cache on a second turn?
 *     That is the whole reason the graph moved behind `read_graph`, and
 *     `cacheReadTokens` is the only honest way to check it.
 */

import { describe, expect, it } from "vitest"
import { alleyEncounter } from "@previz/scene-graph/fixtures"
import type { SceneGraph } from "@previz/scene-graph"

import { reviseSceneAgentic } from "../src/revise-agent"
import { DEFAULT_MODEL_ID, resolveModelId } from "../src/model"

function readEnvVar(name: string): string | undefined {
  const runtime = globalThis as { process?: { env?: Record<string, string | undefined> } }
  return runtime.process?.env?.[name]
}

const HAS_CREDENTIAL = Boolean(
  readEnvVar("AI_GATEWAY_API_KEY") ?? readEnvVar("VERCEL_OIDC_TOKEN")
)

function base(): SceneGraph {
  return structuredClone(alleyEncounter)
}

describe.skipIf(!HAS_CREDENTIAL)("live · agentic revision loop", () => {
  it("LIVE-01 · 그래프를 받지 않고도 read_graph로 씬을 읽고 카메라를 실제로 바꾼다", async () => {
    const graph = base()
    const before = graph.shots[0]?.camera.framing

    const result = await reviseSceneAgentic({
      graph,
      utterance: "첫 번째 샷을 더 가깝게 잡아줘.",
    })

     
    console.log(
      `[LIVE-01] model=${resolveModelId()} ok=${result.ok}`,
      result.ok
        ? JSON.stringify({
            steps: result.steps,
            usage: result.usage,
            ops: result.appliedOps.map((op) => op.op),
            message: result.message,
          })
        : JSON.stringify({
            reasonCode: result.reasonCode,
            operatorMessage: result.operatorMessage,
          })
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.appliedOps.length).toBeGreaterThan(0)
    // Every op must target the camera — the request said nothing about actors.
    expect(result.appliedOps.every((op) => op.op.includes("camera"))).toBe(true)
    expect(result.graph.shots[0]?.camera.framing).not.toBe(before)
  })

  it("LIVE-02 · 범위 밖 요청(사운드)은 decline으로 끝난다 — 엉뚱한 편집을 만들지 않는다", async () => {
    const graph = base()
    const result = await reviseSceneAgentic({
      graph,
      utterance: "배경 음악을 추가해줘.",
    })

     
    console.log(
      `[LIVE-02] ok=${result.ok}`,
      result.ok
        ? JSON.stringify({ ops: result.appliedOps.map((o) => o.op) })
        : JSON.stringify({ reasonCode: result.reasonCode, userMessage: result.userMessage })
    )

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(["out_of_scope", "ambiguous_revision", "unsupported_action"]).toContain(
      result.reasonCode
    )
  })

  it("LIVE-03 · 두 번째 턴에서 안정 프리픽스가 캐시에서 읽힌다", async () => {
    // Same system prompt + same tool definitions, different utterance and a
    // different scene state. If `cacheReadTokens` is 0 on the second turn,
    // the prefix is not stable and the read_graph design is not paying off.
    const first = await reviseSceneAgentic({
      graph: base(),
      utterance: "첫 번째 샷을 더 가깝게 잡아줘.",
    })
    const second = await reviseSceneAgentic({
      graph: base(),
      utterance: "두 번째 샷을 조금 더 길게 해줘.",
    })

    const usageOf = (r: typeof first) => (r.ok ? r.usage : undefined)
     
    console.log(
      `[LIVE-03] model=${DEFAULT_MODEL_ID}`,
      JSON.stringify({ first: usageOf(first), second: usageOf(second) })
    )

    // Reported, not asserted: whether a *provider* caches is its own policy
    // (the default model advertises implicit caching, but a cold cache or a
    // short prefix can legitimately produce 0). Failing the release gate on
    // someone else's cache warm-up would be a flaky test. The number is
    // printed so a human can read it; what this test enforces is only that
    // the loop reports the counter at all.
    expect(usageOf(first)).toBeDefined()
    expect(usageOf(second)).toBeDefined()
    expect(usageOf(second)?.inputTokens).toBeGreaterThan(0)
  })
})
