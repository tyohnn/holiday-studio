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
 * `ANTHROPIC_API_KEY` is configured (see `HAS_API_KEY` below), so CI's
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
 * invented for this file. One case (RM-08, "must decline with a reason
 * code") is expected to be the one most likely to miss the bar — see its
 * judge function's doc comment in `revision-scenarios.ts` for why that is a
 * genuine finding about `ReviseSceneOutputSchema`'s `ops.min(1)` constraint,
 * not a flaw in this harness.
 */

import { describe, expect, it } from "vitest"
import { reviseScene } from "../src/revise-scene"
import { REVISION_CASES, type CaseJudgment } from "../tests/support/revision-scenarios"

function readEnvVar(name: string): string | undefined {
  const runtime = globalThis as { process?: { env?: Record<string, string | undefined> } }
  return runtime.process?.env?.[name]
}

const HAS_API_KEY = Boolean(readEnvVar("ANTHROPIC_API_KEY"))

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
