/**
 * The model layer (`04-agent.md` §7) for `revise_scene` — the counterpart to
 * `representative-prompts.test.ts`'s `plan_scene` harness, and the piece
 * `docs/audit/00-summary.md` §G-6 identifies as flatly missing: every other
 * `revise_scene` test either drives `applyPatch` with hand-written
 * `PatchOp[]` literals, or feeds a scripted fake model that returns exactly
 * the ops the test wants. Neither tests whether a real model can infer the
 * *correct* ops from a free-text utterance, which is exactly what F-PS-005
 * AC1 ("camera, blocking, timing 회귀 시나리오를 통과한다") asks about.
 *
 * Slow, costs money, non-deterministic — kept out of `vitest.config.ts` (the
 * default `test` task) on purpose, same as `representative-prompts.test.ts`.
 * Run explicitly via `pnpm test:model`; skips itself entirely when no
 * an AI Gateway credential is configured (see `HAS_API_KEY` below), so CI's
 * default `test` run — and even an explicit `test:model` run in an
 * environment with no key, such as this one — never depends on network
 * access. The fixed utterance set, starting graphs, and pass/fail judgment
 * for every case live in `../tests/support/revision-scenarios.ts`, shared
 * with `../tests/revision-scenarios.logic.test.ts` (the deterministic proof
 * that the judgment logic itself is correct — see that file's header).
 *
 * Pass bar: **>= 80% (6 of the 7 cases below)**. Chosen to mirror
 * `F-PS-005`'s own acceptance criterion #3, "patch 성공률 80% 이상을 측정할
 * 수 있다" (`docs/specs/features.md`) — this harness reuses that number as
 * the release-gate bar for the same reason `representative-prompts.test.ts`
 * reuses `02-representative-prompts.md`'s literal "8/10" for `plan_scene`:
 * consistent gate framing across both model-backed tools, not a number
 * invented for this file.
 *
 * RM-04 (ambiguous, `judgeNotSilentNoOp`) and RM-08 (out-of-scope,
 * `judgeMustDeclineWithReasonCode`) now judge a proper `{ kind: "decline" }`
 * response as a pass, not just as an acceptable-but-unreachable outcome:
 * `ReviseSceneOutputSchema` (`patch-schema.ts`) was previously `{ ops:
 * z.array(PatchOpSchema).min(1) }`, which structurally forced the model to
 * emit at least one concrete op for *every* request — there was no field a
 * decline could occupy, so RM-08 in particular was expected to fail against
 * a real model (see the prior revision of this comment, and `04-agent.md`
 * §2's "거절 채널이 왜 필요한가"). The schema is now a discriminated union on
 * `kind` (`"ops" | "decline"`), so a real model that follows the updated
 * `REVISE_SCENE_SYSTEM_PROMPT` (`prompts.ts`) can decline RM-08 outright,
 * and RM-04 with `judgeNotSilentNoOp` accepts either a grounded ops
 * interpretation or a decline. Whether a real model actually exercises the
 * new branch for these two cases is exactly what running this suite with
 * an AI Gateway credential set observes — this file cannot itself prove that here
 * (see `HAS_API_KEY` below).
 */

import { describe, expect, it } from "vitest"
import { reviseScene } from "../src/revise-scene"
import { REVISION_CASES, type CaseJudgment } from "../tests/support/revision-scenarios"

function readEnvVar(name: string): string | undefined {
  const runtime = globalThis as { process?: { env?: Record<string, string | undefined> } }
  return runtime.process?.env?.[name]
}

/**
 * Routing goes through the Vercel AI Gateway (`src/model.ts`), which accepts
 * either a static `AI_GATEWAY_API_KEY` or the `VERCEL_OIDC_TOKEN` that
 * `vercel env pull` writes — so either one is enough to run this suite.
 */
const HAS_API_KEY = Boolean(
  readEnvVar("AI_GATEWAY_API_KEY") ?? readEnvVar("VERCEL_OIDC_TOKEN")
)

describe.skipIf(!HAS_API_KEY)("revise_scene revision scenarios (F-PS-005, real model)", () => {
  const results = new Map<string, CaseJudgment>()

  it.each(REVISION_CASES)("$id · $label", async ({ utterance, graph, judge, id }) => {
    const input = graph()
    const result = await reviseScene({ graph: input, utterance })
    const judgment = judge(input, result)
    results.set(id, judgment)
    expect(judgment.detail).toBeTruthy() // always true — surfaces `judgment.detail` in failure output below
    expect(judgment.pass, judgment.detail).toBe(true)
  })

  it("prints the pass count against the >= 80% (6/7) release gate", () => {
    // Only meaningful once the `it.each` block above has populated
    // `results` for every case in the same file run (mirrors
    // `representative-prompts.test.ts`'s identical guard).
    if (results.size < REVISION_CASES.length) return

    const passCount = [...results.values()].filter((r) => r.pass).length
    const bar = Math.ceil(REVISION_CASES.length * 0.8)
    console.log(
      `\nrevise_scene revision scenarios — pass: ${passCount}/${REVISION_CASES.length} ` +
        `(release gate: >= 80%, i.e. >= ${bar}/${REVISION_CASES.length}; F-PS-005 AC3)\n` +
        REVISION_CASES.map((c) => `  ${c.id}: ${results.get(c.id)?.detail ?? "(not run)"}`).join("\n")
    )
  })
})
