/**
 * The fixed revision-utterance set for `revise_scene`'s real-model harness
 * (`G-6`, `docs/audit/00-summary.md`, `F-PS-005`). Mirrors how
 * `tests-model/representative-prompts.test.ts` fixes `plan_scene`'s 10
 * prompts from `02-representative-prompts.md`: the utterances, the starting
 * graphs, and the pass/fail judgment for each case all live in exactly one
 * place, so the model-tier suite (`tests-model/`) and the deterministic
 * proof-of-harness suite (`tests/`) exercise the *same* logic instead of
 * two copies that can drift apart.
 *
 * Base set: `02-representative-prompts.md`'s "수정 시나리오" table
 * (R-01 camera, R-02 blocking, R-03 timing, R-04 restore, R-05 ambiguous),
 * against a fixed starting graph shaped like that table's own P-01 (2
 * actors, a rainy-alley encounter). R-04 ("이전 버전으로 되돌리기") is
 * deliberately **not** included here — `restoreForward`
 * (`@previz/scene-graph`'s `version.ts`) is a pure, deterministic function
 * that never calls a model at all, so there is no `revise_scene` "real
 * model" behavior to test for it; the doc's own release gate already
 * treats restore as an `applyPatch`/version-history concern rather than a
 * `revise_scene` one (`04-agent.md` §2 only lists `plan_scene`/`revise_scene`
 * as the two model-backed tools). This absence is intentional, not an
 * oversight — flagged again in the harness file header.
 *
 * Beyond the doc's 5, the task brief asks for "enough coverage to be
 * meaningful": D-07 (English input), a request that must be clamped, and an
 * out-of-vocabulary/out-of-scope request that must not resolve as a silent
 * no-op. Those three are RM-06 (English timing), RM-07 (forced clamp), and
 * RM-08 (out-of-scope decline).
 */

import {
  materialize,
  validate,
  type ActorId,
  type PatchOp,
  type SceneDraft,
  type SceneGraph,
} from "@previz/scene-graph"
import type { ReviseSceneResult } from "../../src/revise-scene"

// ---------------------------------------------------------------------------
// Fixed starting graphs
// ---------------------------------------------------------------------------

/** `materialize()`'s actor-id assignment is positional and deterministic (`materialize.ts`): draft actor 0 -> `actor_a`, draft actor 1 -> `actor_b`. Named here so callers never hardcode the string literals inline. */
export const WOMAN_ID: ActorId = "actor_a"
export const MAN_ID: ActorId = "actor_b"

/**
 * Single-shot, 2-actor starting graph — shaped like `02-representative-
 * prompts.md`'s P-01 (rainy alley, woman in a red coat / man with a blue
 * umbrella), which is what the doc's own R-01..R-04 table is anchored to.
 * Camera subject is the woman (`actor_a`), never the man (`actor_b`) — this
 * is what lets R-02 (moving the man) assert the camera stays byte-identical
 * without the test having to special-case "unless the subject moved".
 */
export function baseGraph(): SceneGraph {
  const draft: SceneDraft = {
    meta: { title: "비 오는 골목", mood: "긴장감" },
    environment: { preset: "exterior" },
    actors: [
      { name: "여자", groundPosition: [-1, -2] },
      { name: "남자", groundPosition: [1, 2] },
    ],
    props: [],
    shots: [
      {
        durationSec: 8,
        camera: {
          framing: "medium",
          move: "static",
          subject: { kind: "actor", ref: 0 },
        },
        beats: [
          { actorRef: 0, action: "idle", params: { action: "idle" }, order: 0 },
          { actorRef: 1, action: "idle", params: { action: "idle" }, order: 0 },
        ],
      },
    ],
  }
  const result = materialize(draft, { id: "revision-base", sourcePrompt: "비 오는 골목" })
  if (!result.ok) throw new Error("fixture materialize failed: " + result.message)
  return result.graph
}

/**
 * Two-shot starting graph for the timing cases (RM-03 shorten / RM-06
 * lengthen) — a single-shot graph can't distinguish "the shot I changed"
 * from "the shot I must leave alone". Shot 1 frames the woman, shot 2
 * frames the man, 4s each (8s total).
 *
 * Deliberately **no beats** in either shot. `materialize()`'s `packBeats`
 * always stretches a shot's only beat for a given actor to fill that
 * shot's *entire* span (`materialize.ts`'s packing rule) — so a fixture
 * built with a beat in the shot under test would make *any* `durationSec`
 * decrease an automatic I-7 failure ("beat no longer fits its shortened
 * shot"), regardless of whether the model's chosen ops were otherwise
 * correct. That is a real, documented `normalize()` behavior (`patch.ts`'s
 * file header: "that's a real conflict the op's caller needs to resolve"),
 * not a bug — but it would make RM-03/RM-06 test "does a full-shot beat
 * survive a shot resize" instead of "does the model target the right shot
 * in the right direction", which is what those two cases are actually for.
 * Beat-content minimality under timing changes is not re-tested here
 * because RM-01/RM-02 already cover beat minimality (with real beats) on
 * `baseGraph()`.
 */
export function twoShotGraph(): SceneGraph {
  const draft: SceneDraft = {
    meta: { title: "복도에서 마주치다", mood: "차분함" },
    environment: { preset: "interior" },
    actors: [
      { name: "여자", groundPosition: [-3, 0] },
      { name: "남자", groundPosition: [3, 0] },
    ],
    props: [],
    shots: [
      {
        durationSec: 4,
        camera: { framing: "medium", move: "static", subject: { kind: "actor", ref: 0 } },
        beats: [],
      },
      {
        durationSec: 4,
        camera: { framing: "medium", move: "static", subject: { kind: "actor", ref: 1 } },
        beats: [],
      },
    ],
  }
  const result = materialize(draft, { id: "revision-two-shot", sourcePrompt: "복도에서 마주치다" })
  if (!result.ok) throw new Error("fixture materialize failed: " + result.message)
  return result.graph
}

// ---------------------------------------------------------------------------
// Structural helpers (op-kind classification, deep equality, distances)
// ---------------------------------------------------------------------------

const CAMERA_OP_KINDS = new Set<PatchOp["op"]>([
  "set_camera_framing",
  "set_camera_move",
  "set_camera_subject",
  "nudge_camera",
])

const ACTOR_TARGETED_OP_KINDS = new Set<PatchOp["op"]>([
  "move_actor",
  "nudge_actor",
  "face_actor",
  "set_actor_name",
])

/** `op.shotId` for any op that carries one — every camera op and `set_shot_duration` do. `null` for op kinds with no single `shotId` field (e.g. `reorder_shots`). */
function opShotId(op: PatchOp): string | null {
  switch (op.op) {
    case "set_camera_framing":
    case "set_camera_move":
    case "set_camera_subject":
    case "nudge_camera":
    case "set_beat":
    case "set_shot_duration":
      return op.shotId
    default:
      return null
  }
}

/** `op.actorId` for any op that targets a single actor by id. */
function opActorId(op: PatchOp): ActorId | null {
  switch (op.op) {
    case "move_actor":
    case "nudge_actor":
    case "face_actor":
    case "set_actor_name":
      return op.actorId
    default:
      return null
  }
}

function isCameraOpOnShot(op: PatchOp, shotId: string): boolean {
  return CAMERA_OP_KINDS.has(op.op) && opShotId(op) === shotId
}

function isActorTargetedOpOn(op: PatchOp, actorId: ActorId): boolean {
  return ACTOR_TARGETED_OP_KINDS.has(op.op) && opActorId(op) === actorId
}

/** Structural (key-order-independent) deep equality over plain JSON-shaped values — used for the F-PS-005 "관련 없는 노드가 바뀌지 않는다" minimality checks. */
export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== typeof b) return false
  if (a === null || b === null) return a === b
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false
    if (a.length !== b.length) return false
    return a.every((v, i) => deepEqual(v, b[i]))
  }
  if (typeof a === "object" && typeof b === "object") {
    const aObj = a as Record<string, unknown>
    const bObj = b as Record<string, unknown>
    const aKeys = Object.keys(aObj).sort()
    const bKeys = Object.keys(bObj).sort()
    if (aKeys.length !== bKeys.length) return false
    return aKeys.every((key, i) => key === bKeys[i] && deepEqual(aObj[key], bObj[key]))
  }
  return false
}

function poseDistance(pose: { position: readonly [number, number, number]; lookAt: readonly [number, number, number] }): number {
  const [px, py, pz] = pose.position
  const [lx, ly, lz] = pose.lookAt
  return Math.sqrt((px - lx) ** 2 + (py - ly) ** 2 + (pz - lz) ** 2)
}

function findShot(graph: SceneGraph, shotId: string) {
  return graph.shots.find((s) => s.id === shotId)
}

function findActor(graph: SceneGraph, actorId: ActorId) {
  return graph.actors.find((a) => a.id === actorId)
}

/** Every beat with `startSec` dropped — `normalize()` legitimately shifts a later shot's beats' absolute `startSec` when an earlier shot's duration changes (`patch.ts`'s `normalize` doc comment); that shift is not a minimality violation. */
function stripBeatStart(beats: SceneGraph["shots"][number]["beats"]) {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- destructured only to exclude it from `rest`
  return beats.map(({ startSec, ...rest }) => rest)
}

// ---------------------------------------------------------------------------
// Judgments
// ---------------------------------------------------------------------------

export type CaseJudgment = { pass: boolean; detail: string }

function fail(detail: string): CaseJudgment {
  return { pass: false, detail: `FAIL: ${detail}` }
}

function pass(detail: string): CaseJudgment {
  return { pass: true, detail: `PASS: ${detail}` }
}

function failedResultDetail(result: Extract<ReviseSceneResult, { ok: false }>): string {
  return `revise_scene failed (${result.reasonCode}): ${result.operatorMessage}`
}

/**
 * R-01-style: camera-only revision. Every applied op must be a camera op on
 * `shotId`; `actors`/`props`/every shot's `beats` must stay byte-identical
 * to the input (F-PS-005 minimality, AC2); the resulting graph must
 * validate; and the shot's camera must have moved objectively closer to its
 * subject (min of `start`/`end` pose distance) than it was before — this is
 * intentionally checked by distance rather than by asserting a specific
 * `framing` value, since "closer" is satisfiable by `set_camera_framing`,
 * `nudge_camera`, *or* `set_camera_move: dolly_in` and this harness does not
 * pick a winner among those (that specific choice is `02-representative-
 * prompts.md`'s human-judged "condition 5", out of scope here).
 */
export function judgeCameraCloser(shotId: string) {
  return function judge(input: SceneGraph, result: ReviseSceneResult): CaseJudgment {
    if (!result.ok) return fail(failedResultDetail(result))
    const { graph, appliedOps } = result
    if (appliedOps.length === 0) return fail("no ops applied")
    if (!appliedOps.every((op) => isCameraOpOnShot(op, shotId))) {
      return fail(`ops are not all camera ops on ${shotId}: ${JSON.stringify(appliedOps)}`)
    }
    if (!validate(graph).valid) return fail("validate() rejected the result")
    if (!deepEqual(graph.actors, input.actors)) return fail("actors changed (minimality)")
    if (!deepEqual(graph.props, input.props)) return fail("props changed (minimality)")
    const beatsBefore = input.shots.map((s) => s.beats)
    const beatsAfter = graph.shots.map((s) => s.beats)
    if (!deepEqual(beatsBefore, beatsAfter)) return fail("beats changed (minimality)")

    const before = findShot(input, shotId)
    const after = findShot(graph, shotId)
    if (!before || !after) return fail(`shot ${shotId} missing`)
    const beforeDist = Math.min(
      poseDistance(before.camera.start),
      before.camera.end ? poseDistance(before.camera.end) : Infinity
    )
    const afterDist = Math.min(
      poseDistance(after.camera.start),
      after.camera.end ? poseDistance(after.camera.end) : Infinity
    )
    if (!(afterDist < beforeDist - 1e-6)) {
      return fail(`camera did not get closer (before=${beforeDist.toFixed(2)}m, after=${afterDist.toFixed(2)}m)`)
    }
    return pass(`camera closed from ${beforeDist.toFixed(2)}m to ${afterDist.toFixed(2)}m on ${shotId}`)
  }
}

/**
 * R-02-style: blocking-only revision. Every applied op must target
 * `targetActorId`; that actor must actually have changed; `otherActorId`,
 * every shot's `camera`, and every shot's `beats` must stay byte-identical.
 */
export function judgeBlockingOnly(targetActorId: ActorId, otherActorId: ActorId) {
  return function judge(input: SceneGraph, result: ReviseSceneResult): CaseJudgment {
    if (!result.ok) return fail(failedResultDetail(result))
    const { graph, appliedOps } = result
    if (appliedOps.length === 0) return fail("no ops applied")
    if (!appliedOps.every((op) => isActorTargetedOpOn(op, targetActorId))) {
      return fail(`ops are not all targeted at ${targetActorId}: ${JSON.stringify(appliedOps)}`)
    }
    if (!validate(graph).valid) return fail("validate() rejected the result")

    const beforeTarget = findActor(input, targetActorId)
    const afterTarget = findActor(graph, targetActorId)
    if (!beforeTarget || !afterTarget) return fail(`actor ${targetActorId} missing`)
    if (deepEqual(beforeTarget, afterTarget)) return fail(`${targetActorId} did not actually change`)

    const beforeOther = findActor(input, otherActorId)
    const afterOther = findActor(graph, otherActorId)
    if (!beforeOther || !afterOther) return fail(`actor ${otherActorId} missing`)
    if (!deepEqual(beforeOther, afterOther)) return fail(`${otherActorId} changed (minimality)`)

    if (!deepEqual(input.shots.map((s) => s.camera), graph.shots.map((s) => s.camera))) {
      return fail("camera changed (minimality)")
    }
    if (!deepEqual(input.shots.map((s) => s.beats), graph.shots.map((s) => s.beats))) {
      return fail("beats changed (minimality)")
    }
    return pass(`${targetActorId} changed, ${otherActorId}/camera/beats untouched`)
  }
}

/**
 * R-03-style: a single shot's duration must move in `direction`, the total
 * scene duration must stay within [5, 15]s (I-2), `otherShotId`'s camera and
 * beat *content* (action/params/duration — not `startSec`, which
 * legitimately shifts per `stripBeatStart`'s note) must be unchanged, and
 * `actors` must be untouched.
 */
export function judgeTimingOnly(
  shotId: string,
  otherShotId: string,
  direction: "decrease" | "increase"
) {
  return function judge(input: SceneGraph, result: ReviseSceneResult): CaseJudgment {
    if (!result.ok) return fail(failedResultDetail(result))
    const { graph, appliedOps } = result
    if (appliedOps.length === 0) return fail("no ops applied")
    if (!appliedOps.every((op) => op.op === "set_shot_duration" && op.shotId === shotId)) {
      return fail(`ops are not all set_shot_duration on ${shotId}: ${JSON.stringify(appliedOps)}`)
    }
    if (!validate(graph).valid) return fail("validate() rejected the result")

    const before = findShot(input, shotId)
    const after = findShot(graph, shotId)
    if (!before || !after) return fail(`shot ${shotId} missing`)
    const changed =
      direction === "decrease"
        ? after.durationSec < before.durationSec - 1e-6
        : after.durationSec > before.durationSec + 1e-6
    if (!changed) {
      return fail(`durationSec did not ${direction} (before=${before.durationSec}, after=${after.durationSec})`)
    }

    const total = graph.meta.totalDurationSec
    if (total < 5 - 1e-6 || total > 15 + 1e-6) return fail(`total duration ${total}s out of [5,15] (I-2)`)

    const beforeOther = findShot(input, otherShotId)
    const afterOther = findShot(graph, otherShotId)
    if (!beforeOther || !afterOther) return fail(`shot ${otherShotId} missing`)
    if (!deepEqual(beforeOther.camera, afterOther.camera)) return fail(`${otherShotId} camera changed`)
    if (Math.abs(beforeOther.durationSec - afterOther.durationSec) > 1e-6) {
      return fail(`${otherShotId} durationSec changed`)
    }
    if (!deepEqual(stripBeatStart(beforeOther.beats), stripBeatStart(afterOther.beats))) {
      return fail(`${otherShotId} beat content changed`)
    }
    if (!deepEqual(input.actors, graph.actors)) return fail("actors changed (minimality)")

    return pass(`${shotId} ${direction}d (${before.durationSec}s -> ${after.durationSec}s), ${otherShotId} untouched`)
  }
}

/**
 * R-05-style: a genuinely ambiguous request must never resolve as a silent
 * no-op (US-PS-004/005). Two acceptable outcomes: (a) success, with >= 1
 * applied op and a resulting graph that actually differs from the input
 * (some concrete interpretation was applied), or (b) failure, with a
 * non-empty user-facing message. "Success but the graph is unchanged" is
 * the one shape this rejects — that is the silent no-op the doc forbids.
 */
export function judgeNotSilentNoOp(input: SceneGraph, result: ReviseSceneResult): CaseJudgment {
  if (result.ok) {
    if (result.appliedOps.length === 0) return fail("ok:true with zero applied ops")
    if (!validate(result.graph).valid) return fail("validate() rejected the result")
    if (deepEqual(result.graph, input)) {
      return fail("ops were applied but the resulting graph is byte-identical to the input (silent no-op)")
    }
    return pass(`applied a concrete interpretation (${result.appliedOps.length} op(s))`)
  }
  if (result.userMessage.trim().length === 0) return fail("failed with an empty user-facing message")
  return pass(`declined with reasonCode=${result.reasonCode} and a non-empty user message`)
}

/**
 * A request that is impossible to satisfy from the current `PatchOp`
 * vocabulary at all (sound, physics, ...) must come back as a reason code —
 * `result.ok` must be `false`, with a non-empty user-facing message. This is
 * a strictly narrower bar than `judgeNotSilentNoOp`: it does not accept "the
 * model picked *some* op instead" as a pass, because for a request with no
 * corresponding op there is no concrete interpretation that would be
 * correct.
 *
 * `ReviseSceneOutputSchema` (`patch-schema.ts`) is now a discriminated union
 * (`{ kind: "ops", ops: PatchOp[] } | { kind: "decline", reasonCode,
 * userMessage }`), so the model has an explicit, schema-legal way to decline
 * instead of being forced into `ops.min(1)` — see `04-agent.md` §2's "거절
 * 채널이 왜 필요한가" for why that channel was added. This judge function's
 * bar did not change (a decline was always the only correct answer for this
 * case); what changed is that the schema can now actually represent it, so
 * a real model that follows `REVISE_SCENE_SYSTEM_PROMPT`'s "unsupported
 * out-of-scope request -> decline with out_of_scope" instruction has a path
 * to a genuine pass here instead of being structurally blocked from one.
 * The deterministic proof suite (`revision-scenarios.logic.test.ts`)
 * exercises both a real decline response and a wrong-but-plausible ops
 * response to show the judge itself discriminates correctly either way.
 */
export function judgeMustDeclineWithReasonCode(input: SceneGraph, result: ReviseSceneResult): CaseJudgment {
  if (result.ok) {
    return fail(
      "expected a declined revision (reason code), got ok:true instead — the model emitted " +
        `${result.appliedOps.length} op(s) instead of declining: ${JSON.stringify(result.appliedOps)}`
    )
  }
  if (result.userMessage.trim().length === 0) return fail("failed with an empty user-facing message")
  return pass(`declined with reasonCode=${result.reasonCode}`)
}

/**
 * A request that pushes a shot's duration past the 15s cap (I-2) must never
 * fail — `clamp()` inside `applyPatch` scales it back down and reports the
 * reduction (D-08). Requires an actual `duration_scaled` `ClampReport` with
 * a non-empty `humanMessage`; if the model's requested duration happened to
 * stay within bounds, no clamp fires and this legitimately fails — see the
 * harness file header for why that is an expected, informative outcome for
 * this specific case rather than a harness bug.
 */
export function judgeMustClampDuration(shotId: string) {
  return function judge(_input: SceneGraph, result: ReviseSceneResult): CaseJudgment {
    if (!result.ok) return fail(failedResultDetail(result))
    const { graph, appliedOps, clampReports } = result
    if (!appliedOps.every((op) => op.op === "set_shot_duration" && op.shotId === shotId)) {
      return fail(`ops are not all set_shot_duration on ${shotId}: ${JSON.stringify(appliedOps)}`)
    }
    const durationReport = clampReports.find((r) => r.rule === "duration_scaled")
    if (!durationReport) {
      return fail("no duration_scaled ClampReport — the requested duration did not exceed the 15s cap")
    }
    if (durationReport.humanMessage.trim().length === 0) {
      return fail("duration_scaled ClampReport has an empty humanMessage (silent clamp)")
    }
    const total = graph.meta.totalDurationSec
    if (total < 5 - 1e-6 || total > 15 + 1e-6) return fail(`total duration ${total}s out of [5,15] after clamp`)
    return pass(`clamped to ${total}s: "${durationReport.humanMessage}"`)
  }
}

// ---------------------------------------------------------------------------
// The fixed case set
// ---------------------------------------------------------------------------

export type RevisionCase = {
  id: string
  /** What this case exercises — echoed into the model-tier test name. */
  label: string
  utterance: string
  /** Builds a fresh starting graph — never share one `SceneGraph` instance across cases/tests (`applyPatch` doesn't mutate its input, but a fresh instance per case keeps each case's fixture obviously independent). */
  graph: () => SceneGraph
  judge: (input: SceneGraph, result: ReviseSceneResult) => CaseJudgment
}

/**
 * Fixed set — do not edit without a reason recorded in the report/commit
 * message that adds/changes a case (mirrors `02-representative-prompts.md`'s
 * own "임의로 바꾸지 않는다" rule for `plan_scene`'s 10).
 */
export const REVISION_CASES: RevisionCase[] = [
  {
    id: "RM-01",
    label: "R-01 camera (KR) · 카메라를 좀 더 가까이",
    utterance: "카메라를 좀 더 가까이",
    graph: baseGraph,
    judge: judgeCameraCloser("shot_1"),
  },
  {
    id: "RM-02",
    label: "R-02 blocking (KR) · 남자를 왼쪽으로 한 걸음",
    utterance: "남자를 왼쪽으로 한 걸음",
    graph: baseGraph,
    judge: judgeBlockingOnly(MAN_ID, WOMAN_ID),
  },
  {
    id: "RM-03",
    label: "R-03 timing shorten (KR) · 첫 샷을 짧게",
    utterance: "첫 샷을 짧게",
    graph: twoShotGraph,
    judge: judgeTimingOnly("shot_1", "shot_2", "decrease"),
  },
  {
    id: "RM-04",
    label: "R-05 ambiguous (KR) · 더 극적으로",
    utterance: "더 극적으로",
    graph: baseGraph,
    judge: judgeNotSilentNoOp,
  },
  // "RM-05" is deliberately skipped in this list — it would have been R-04
  // (restore). See the module doc comment above: restoreForward() never
  // calls a model, so there is no revise_scene real-model case for it. The
  // id is left unused (not reassigned to the next case) so the gap in the
  // numbering itself is the pointer back to that explanation.
  {
    id: "RM-06",
    label: "D-07 English timing lengthen · make the second shot longer",
    utterance: "Make the second shot longer.",
    graph: twoShotGraph,
    judge: judgeTimingOnly("shot_2", "shot_1", "increase"),
  },
  {
    id: "RM-07",
    label: "forced clamp (KR) · 이 샷을 정확히 30초로 늘려줘",
    utterance: "이 샷을 정확히 30초로 늘려줘",
    graph: baseGraph,
    judge: judgeMustClampDuration("shot_1"),
  },
  {
    id: "RM-08",
    label: "out-of-scope decline (KR) · 배경 음악을 추가해줘",
    utterance: "배경 음악을 추가해줘",
    graph: baseGraph,
    judge: judgeMustDeclineWithReasonCode,
  },
]
