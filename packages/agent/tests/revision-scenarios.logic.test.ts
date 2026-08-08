/**
 * Proves that `tests/support/revision-scenarios.ts`'s judge functions
 * actually discriminate — not that they always return `pass: true` by
 * construction. This is the deterministic counterpart the task brief
 * requires alongside `tests-model/revise-scene-revision-scenarios.test.ts`:
 * since there is no AI Gateway credential in this environment, the real-model
 * suite cannot be observed passing here, so this file instead drives
 * `reviseScene()` with scripted mock models (`tests/support/mock-model.ts` —
 * no network, no key) and checks that every judge function:
 *
 *   1. reports `pass: true` for a response shaped the way a correct model
 *      response should be, and
 *   2. reports `pass: false` for at least one response that is *plausibly
 *      wrong in a specific way a real model could actually produce* (wrong
 *      framing direction, wrong actor targeted, duration moved the wrong
 *      way, an op that changes something it shouldn't, a same-value op that
 *      is a graph-level no-op, a harmless-but-irrelevant op standing in for
 *      a request the vocabulary can't satisfy).
 *
 * Without both directions, a judge function that always returned `pass:
 * true` would make every case in the model-tier suite look green regardless
 * of what the model actually did — exactly the "scripted fake model
 * confirms exactly what the test wants" failure mode `docs/audit/
 * 00-summary.md` §G-6 calls out in the *existing* `revise_scene` tests. This
 * file is what stands between "the harness's assertions are correct" and
 * "trust me".
 *
 * Part of the default `test` task (`tests/**` — see `vitest.config.ts`), so
 * this coverage runs on every `pnpm test`, unlike the real-model suite.
 */

import { describe, expect, it } from "vitest"
import { reviseScene } from "../src/revise-scene"
import { createJsonStreamModel } from "./support/mock-model"
import {
  MAN_ID,
  WOMAN_ID,
  baseGraph,
  twoShotGraph,
  judgeCameraCloser,
  judgeBlockingOnly,
  judgeTimingOnly,
  judgeNotSilentNoOp,
  judgeMustClampDuration,
  judgeMustDeclineWithReasonCode,
} from "./support/revision-scenarios"

describe("revision-scenarios judge functions (RM-01 camera)", () => {
  const judge = judgeCameraCloser("shot_1")

  it("PASS · narrower framing on the target shot only, everything else untouched", async () => {
    const input = baseGraph()
    const model = createJsonStreamModel([{ kind: "ops", ops: [{ op: "set_camera_framing", shotId: "shot_1", framing: "close" }] }])
    const result = await reviseScene({ graph: input, utterance: "카메라를 좀 더 가까이", model })
    expect(judge(input, result).pass).toBe(true)
  })

  it("FAIL · a real-but-wrong response (camera moved farther away, not closer) is caught", async () => {
    const input = baseGraph()
    const model = createJsonStreamModel([{ kind: "ops", ops: [{ op: "set_camera_framing", shotId: "shot_1", framing: "wide" }] }])
    const result = await reviseScene({ graph: input, utterance: "카메라를 좀 더 가까이", model })
    const judgment = judge(input, result)
    expect(judgment.pass).toBe(false)
    expect(judgment.detail).toContain("did not get closer")
  })

  it("FAIL · a mixed-kind response (camera + an unrelated actor op) is caught", async () => {
    const input = baseGraph()
    const model = createJsonStreamModel([
      {
        kind: "ops",
        ops: [
          { op: "set_camera_framing", shotId: "shot_1", framing: "close" },
          { op: "move_actor", actorId: "actor_b", to: [5, 0, 5] },
        ],
      },
    ])
    const result = await reviseScene({ graph: input, utterance: "카메라를 좀 더 가까이", model })
    const judgment = judge(input, result)
    expect(judgment.pass).toBe(false)
    expect(judgment.detail).toContain("not all camera ops")
  })
})

describe("revision-scenarios judge functions (RM-02 blocking)", () => {
  const judge = judgeBlockingOnly(MAN_ID, WOMAN_ID)

  it("PASS · the named actor moves, the other actor/camera/beats stay untouched", async () => {
    const input = baseGraph()
    const model = createJsonStreamModel([{ kind: "ops", ops: [{ op: "nudge_actor", actorId: "actor_b", direction: "left", meters: 1 }] }])
    const result = await reviseScene({ graph: input, utterance: "남자를 왼쪽으로 한 걸음", model })
    expect(judge(input, result).pass).toBe(true)
  })

  it("FAIL · the wrong actor moved is caught", async () => {
    const input = baseGraph()
    const model = createJsonStreamModel([{ kind: "ops", ops: [{ op: "nudge_actor", actorId: "actor_a", direction: "left", meters: 1 }] }])
    const result = await reviseScene({ graph: input, utterance: "남자를 왼쪽으로 한 걸음", model })
    const judgment = judge(input, result)
    expect(judgment.pass).toBe(false)
    expect(judgment.detail).toContain("not all targeted at actor_b")
  })
})

describe("revision-scenarios judge functions (RM-03 timing shorten)", () => {
  const judge = judgeTimingOnly("shot_1", "shot_2", "decrease")

  it("PASS · first shot shortened, second shot's content untouched", async () => {
    const input = twoShotGraph()
    const model = createJsonStreamModel([{ kind: "ops", ops: [{ op: "set_shot_duration", shotId: "shot_1", durationSec: 2 }] }])
    const result = await reviseScene({ graph: input, utterance: "첫 샷을 짧게", model })
    expect(judge(input, result).pass).toBe(true)
  })

  it("FAIL · duration moved the wrong direction (lengthened instead of shortened) is caught", async () => {
    const input = twoShotGraph()
    const model = createJsonStreamModel([{ kind: "ops", ops: [{ op: "set_shot_duration", shotId: "shot_1", durationSec: 6 }] }])
    const result = await reviseScene({ graph: input, utterance: "첫 샷을 짧게", model })
    const judgment = judge(input, result)
    expect(judgment.pass).toBe(false)
    expect(judgment.detail).toContain("did not decrease")
  })
})

describe("revision-scenarios judge functions (RM-06 timing lengthen, English)", () => {
  const judge = judgeTimingOnly("shot_2", "shot_1", "increase")

  it("PASS · second shot lengthened, first shot's content untouched", async () => {
    const input = twoShotGraph()
    const model = createJsonStreamModel([{ kind: "ops", ops: [{ op: "set_shot_duration", shotId: "shot_2", durationSec: 6 }] }])
    const result = await reviseScene({ graph: input, utterance: "Make the second shot longer.", model })
    expect(judge(input, result).pass).toBe(true)
  })

  it("FAIL · duration moved the wrong direction (shortened instead of lengthened) is caught", async () => {
    const input = twoShotGraph()
    const model = createJsonStreamModel([{ kind: "ops", ops: [{ op: "set_shot_duration", shotId: "shot_2", durationSec: 2 }] }])
    const result = await reviseScene({ graph: input, utterance: "Make the second shot longer.", model })
    const judgment = judge(input, result)
    expect(judgment.pass).toBe(false)
    expect(judgment.detail).toContain("did not increase")
  })
})

describe("revision-scenarios judge functions (RM-04 ambiguous / not-silent-no-op)", () => {
  it("PASS · a concrete op that actually changes the graph", async () => {
    const input = baseGraph()
    const model = createJsonStreamModel([{ kind: "ops", ops: [{ op: "set_camera_framing", shotId: "shot_1", framing: "close" }] }])
    const result = await reviseScene({ graph: input, utterance: "더 극적으로", model })
    expect(judgeNotSilentNoOp(input, result).pass).toBe(true)
  })

  it("PASS · declining with a reason code and a user-facing message is also acceptable", async () => {
    const input = baseGraph()
    const model = createJsonStreamModel([
      {
        kind: "decline",
        reasonCode: "ambiguous_revision",
        userMessage: "어떤 부분을 더 극적으로 바꾸고 싶으신지 조금 더 말씀해 주시겠어요?",
      },
    ])
    const result = await reviseScene({ graph: input, utterance: "더 극적으로", model })
    const judgment = judgeNotSilentNoOp(input, result)
    expect(judgment.pass).toBe(true)
    expect(judgment.detail).toContain("declined with reasonCode=ambiguous_revision")
  })

  it("FAIL · an op that is applied but leaves the graph byte-identical is caught (silent no-op)", async () => {
    const input = baseGraph()
    // shot_1's framing is already "medium" — re-asserting the same value is
    // a real shape a model can produce (a "safe" op that satisfies the
    // schema without committing to any interpretation) and resolveCamera is
    // deterministic, so the resulting graph is byte-identical to the input.
    const model = createJsonStreamModel([{ kind: "ops", ops: [{ op: "set_camera_framing", shotId: "shot_1", framing: "medium" }] }])
    const result = await reviseScene({ graph: input, utterance: "더 극적으로", model })
    const judgment = judgeNotSilentNoOp(input, result)
    expect(judgment.pass).toBe(false)
    expect(judgment.detail).toContain("silent no-op")
  })
})

describe("revision-scenarios judge functions (RM-07 forced clamp)", () => {
  const judge = judgeMustClampDuration("shot_1")

  it("PASS · a duration far past the 15s cap gets clamped and reported", async () => {
    const input = baseGraph()
    const model = createJsonStreamModel([{ kind: "ops", ops: [{ op: "set_shot_duration", shotId: "shot_1", durationSec: 30 }] }])
    const result = await reviseScene({ graph: input, utterance: "이 샷을 정확히 30초로 늘려줘", model })
    const judgment = judge(input, result)
    expect(judgment.pass).toBe(true)
  })

  it("FAIL · a duration that never exceeds the cap correctly reports no clamp fired", async () => {
    const input = baseGraph()
    const model = createJsonStreamModel([{ kind: "ops", ops: [{ op: "set_shot_duration", shotId: "shot_1", durationSec: 9 }] }])
    const result = await reviseScene({ graph: input, utterance: "이 샷을 정확히 30초로 늘려줘", model })
    const judgment = judge(input, result)
    expect(judgment.pass).toBe(false)
    expect(judgment.detail).toContain("no duration_scaled ClampReport")
  })
})

describe("revision-scenarios judge functions (RM-08 out-of-scope decline)", () => {
  it("PASS · declining sound with a reason code and user message", async () => {
    const input = baseGraph()
    const model = createJsonStreamModel([
      {
        kind: "decline",
        reasonCode: "out_of_scope",
        userMessage: "지금 버전에서는 사운드를 추가할 수 없어요.",
      },
    ])
    const result = await reviseScene({ graph: input, utterance: "배경 음악을 추가해줘", model })
    const judgment = judgeMustDeclineWithReasonCode(input, result)
    expect(judgment.pass).toBe(true)
    expect(judgment.detail).toContain("declined with reasonCode=out_of_scope")
  })

  it("FAIL · picking a harmless-but-irrelevant op instead of declining is caught — the exact schema-gap shape documented in revision-scenarios.ts", async () => {
    const input = baseGraph()
    const model = createJsonStreamModel([{ kind: "ops", ops: [{ op: "set_environment", patch: {} }] }])
    const result = await reviseScene({ graph: input, utterance: "배경 음악을 추가해줘", model })
    const judgment = judgeMustDeclineWithReasonCode(input, result)
    expect(judgment.pass).toBe(false)
    expect(judgment.detail).toContain("ok:true instead")
  })
})
