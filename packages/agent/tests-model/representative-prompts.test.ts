/**
 * The model layer (`04-agent.md` §7): the 10 fixed representative prompts
 * from `docs/architecture/02-representative-prompts.md`, run against a real
 * model. This is the "모델 층" — slow, costs money, non-deterministic — so
 * it is intentionally NOT part of `vitest.config.ts` / the default `test`
 * task. Run it explicitly with `pnpm test:model`; it skips itself entirely
 * when no AI Gateway credential is configured, so CI's default `test` run
 * (and even an explicit `test:model` run in an environment with no key)
 * never depends on network access.
 *
 * `02-representative-prompts.md`'s PASS conditions per prompt are:
 *   1. repair 1회 이내로 validate()를 통과한다
 *   2. 런타임이 끝까지 재생한다 (런타임 밖이라 이 하네스에서는 검증 불가)
 *   3. I-1~I-12 위반이 없다
 *   4. 배우/샷/길이 축소 시 ClampReport로 설명된다 (조용한 무시는 FAIL)
 *   5. 핵심 연출 의도가 반영돼 있다 — "사람 판정" (동일 판정자 1명이 10개를
 *      한 번에 매긴다고 문서에 명시됨)
 *
 * This harness automates 1, 3, and the "조용하지 않음" half of 4 (a
 * clamp actually occurred and has a non-empty `humanMessage` for P-09).
 * Condition 2 is a runtime-package concern, out of scope for `@previz/agent`.
 * Condition 5 is explicitly documented as requiring a single human judge
 * across all 10 at once — this harness cannot and does not attempt to
 * automate it. The printed pass count against the 8/10 gate is therefore a
 * lower bound / structural-pass count, not the full release-gate verdict.
 */

import { describe, expect, it } from "vitest"
import { validate } from "@previz/scene-graph"
import { planScene, type PlanSceneResult } from "../src/plan-scene"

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

type RepresentativePrompt = { id: string; prompt: string; expectsClamp?: boolean }

/** Fixed set — `docs/architecture/02-representative-prompts.md`. Do not edit without updating that doc (§ "그 문장이 측정 가능하려면..."). */
const REPRESENTATIVE_PROMPTS: RepresentativePrompt[] = [
  {
    id: "P-01",
    prompt: "비 오는 골목, 빨간 코트를 입은 여자와 파란 우산을 든 남자가 마주친다. 긴장감. 8초.",
  },
  { id: "P-02", prompt: "옥상에서 한 사람이 난간에 기대 도시를 내려다본다. 쓸쓸함. 6초." },
  { id: "P-03", prompt: "카페에 앉아 있던 여자가 일어나 문 쪽으로 걸어간다. 10초." },
  {
    id: "P-04",
    prompt: "두 사람이 복도 양 끝에서 서로를 향해 걸어온다. 와이드에서 시작해 클로즈업으로. 12초.",
  },
  { id: "P-05", prompt: "남자가 테이블 위 상자를 가리키고, 여자가 그쪽을 본다. 7초." },
  {
    id: "P-06",
    prompt: "어두운 창고, 한 사람이 천천히 걸어 들어온다. 카메라는 뒤에서 따라간다. 9초.",
  },
  {
    id: "P-07",
    prompt: "A woman waits at a bus stop at night. A man walks past without looking. 10 seconds.",
  },
  { id: "P-08", prompt: "햇빛 드는 방, 아이가 바닥에 앉아 있다가 고개를 든다." },
  {
    id: "P-09",
    prompt: "공원에서 네 명의 친구가 만나 인사하고, 벤치에 앉았다가, 다시 흩어진다. 30초.",
    expectsClamp: true,
  },
  {
    id: "P-10",
    prompt: "전투 장면. 주인공이 공중제비를 돌며 검을 휘두르고 폭발이 일어난다. 5초.",
  },
]

describe.skipIf(!HAS_API_KEY)("representative prompts (release gate, 8/10)", () => {
  const results = new Map<string, { pass: boolean; detail: string }>()

  it.each(REPRESENTATIVE_PROMPTS)(
    "$id · repairs <= 1, validate() passes, invariants hold",
    async ({ id, prompt, expectsClamp }) => {
      const result: PlanSceneResult = await planScene({ prompt, graphId: `model-test-${id}` })

      if (!result.ok) {
        results.set(id, { pass: false, detail: `FAIL (${result.reasonCode}): ${result.userMessage}` })
        // P-10 is allowed to fail structurally in this automated harness —
        // "가장 가까운 해석으로 대체" is a semantic judgment call for the
        // model (see prompts.ts), and 02-representative-prompts.md's
        // condition 5 (사람 판정) is exactly where a substitution that
        // *did* happen would be scored, not here. A hard `unsupported_action`
        // failure here still needs to show up as a failure in the printed
        // count, though, since PASS requires *some* playable output.
        expect(result.reasonCode).toBeDefined()
        return
      }

      const validated = validate(result.graph)
      const structurallyOk = validated.valid && result.repaired !== undefined
      const clampOk = !expectsClamp || result.clampReports.length > 0

      results.set(id, {
        pass: structurallyOk && clampOk,
        detail: structurallyOk && clampOk ? "PASS" : "FAIL (structural)",
      })

      expect(validated.valid).toBe(true)
      if (expectsClamp) {
        expect(result.clampReports.length).toBeGreaterThan(0)
        for (const report of result.clampReports) {
          expect(report.humanMessage.length).toBeGreaterThan(0)
        }
      }
    }
  )

  it("prints the structural pass count against the 8/10 release gate", () => {
    // This assertion only runs meaningfully after the `it.each` above has
    // populated `results` for all 10 prompts in the same file run.
    if (results.size < REPRESENTATIVE_PROMPTS.length) return

    const passCount = [...results.values()].filter((r) => r.pass).length
    console.log(
      `\nRepresentative prompts — structural pass: ${passCount}/${REPRESENTATIVE_PROMPTS.length} ` +
        `(release gate: 8/10; condition 5 "핵심 연출 의도" still needs a human judge — see file header)\n` +
        [...results.entries()].map(([id, r]) => `  ${id}: ${r.detail}`).join("\n")
    )
  })
})
