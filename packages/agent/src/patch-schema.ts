/**
 * A zod schema for `@previz/scene-graph`'s `PatchOp` union, so the model can
 * be constrained (via structured output) to emit *only* `PatchOp[]` — never
 * a whole graph (`04-agent.md` §2, F-PS-005). Built by composing the real
 * schemas `@previz/scene-graph` already exports (`RefSchema`, `Vec3Schema`,
 * `BeatSchema`, `ShotSchema`, `EnvironmentSchema`, ...) rather than
 * re-declaring field shapes, so this schema can't silently drift from the
 * contract package's actual types for the parts that are shared.
 *
 * `NudgeCameraAxis`/`NudgeActorDirection` have no exported schema (only TS
 * union types) in `@previz/scene-graph`, so their literal sets are
 * duplicated here from `01-scene-graph.md` §4 / `patch.ts`'s `PatchOp`
 * union — if those ever change, this file and `patch.ts` must change
 * together (the `AssertPatchOpSchemaMatches` check below fails the build if
 * they drift apart).
 */

import { z } from "zod"
import {
  ActorIdSchema,
  CameraFramingSchema,
  CameraMoveSchema,
  EnvironmentSchema,
  RefSchema,
  ShotSchema,
  Vec3Schema,
  BeatSchema,
} from "@previz/scene-graph"
import type { PatchOp, ReasonCode } from "@previz/scene-graph"

const NudgeCameraAxisSchema = z.enum(["in", "out", "left", "right", "up", "down"])
const NudgeActorDirectionSchema = z.enum(["left", "right", "forward", "back"])

const SetCameraFramingOpSchema = z.object({
  op: z.literal("set_camera_framing"),
  shotId: z.string().min(1),
  framing: CameraFramingSchema,
})

const SetCameraMoveOpSchema = z.object({
  op: z.literal("set_camera_move"),
  shotId: z.string().min(1),
  move: CameraMoveSchema,
})

const SetCameraSubjectOpSchema = z.object({
  op: z.literal("set_camera_subject"),
  shotId: z.string().min(1),
  subject: RefSchema,
})

const NudgeCameraOpSchema = z.object({
  op: z.literal("nudge_camera"),
  shotId: z.string().min(1),
  axis: NudgeCameraAxisSchema,
  meters: z.number(),
})

const MoveActorOpSchema = z.object({
  op: z.literal("move_actor"),
  actorId: ActorIdSchema,
  to: Vec3Schema,
})

const NudgeActorOpSchema = z.object({
  op: z.literal("nudge_actor"),
  actorId: ActorIdSchema,
  direction: NudgeActorDirectionSchema,
  meters: z.number(),
})

const FaceActorOpSchema = z.object({
  op: z.literal("face_actor"),
  actorId: ActorIdSchema,
  target: RefSchema,
})

const SetBeatOpSchema = z.object({
  op: z.literal("set_beat"),
  shotId: z.string().min(1),
  beat: BeatSchema,
})

const RemoveBeatOpSchema = z.object({
  op: z.literal("remove_beat"),
  beatId: z.string().min(1),
})

const SetShotDurationOpSchema = z.object({
  op: z.literal("set_shot_duration"),
  shotId: z.string().min(1),
  durationSec: z.number(),
})

const AddShotOpSchema = z.object({
  op: z.literal("add_shot"),
  afterShotId: z.string().min(1).nullable(),
  shot: ShotSchema.omit({ index: true, startSec: true }),
})

const RemoveShotOpSchema = z.object({
  op: z.literal("remove_shot"),
  shotId: z.string().min(1),
})

const ReorderShotsOpSchema = z.object({
  op: z.literal("reorder_shots"),
  order: z.array(z.string().min(1)),
})

const SetActorNameOpSchema = z.object({
  op: z.literal("set_actor_name"),
  actorId: ActorIdSchema,
  name: z.string().min(1),
})

const SetEnvironmentOpSchema = z.object({
  op: z.literal("set_environment"),
  patch: EnvironmentSchema.partial(),
})

/** Every `PatchOp` variant (`01-scene-graph.md` §4), as a discriminated union on `op`. */
export const PatchOpSchema = z.discriminatedUnion("op", [
  SetCameraFramingOpSchema,
  SetCameraMoveOpSchema,
  SetCameraSubjectOpSchema,
  NudgeCameraOpSchema,
  MoveActorOpSchema,
  NudgeActorOpSchema,
  FaceActorOpSchema,
  SetBeatOpSchema,
  RemoveBeatOpSchema,
  SetShotDurationOpSchema,
  AddShotOpSchema,
  RemoveShotOpSchema,
  ReorderShotsOpSchema,
  SetActorNameOpSchema,
  SetEnvironmentOpSchema,
])

export type PatchOpInput = z.infer<typeof PatchOpSchema>

/**
 * The three reason codes `revise_scene` may decline with (`04-agent.md`
 * §2's "거절 채널이 왜 필요한가"). A strict subset of `@previz/scene-graph`'s
 * full `ReasonCode` — `structured_output_failed`, `validation_failed`, and
 * `dangling_reference` are never something the *model* decides; they only
 * ever come from this package's own plumbing (a failed/malformed structured
 * output, or a downstream `applyPatch` failure), never from the model
 * choosing to decline. Declared as its own literal union (not reused from
 * `ReasonCode` directly) so the schema's enum and the type stay in lockstep
 * — `AssertExactType` below fails to typecheck if they drift.
 */
export type ReviseSceneDeclineReasonCode = Extract<
  ReasonCode,
  "ambiguous_revision" | "out_of_scope" | "unsupported_action"
>

const ReviseSceneDeclineReasonCodeSchema = z.enum([
  "ambiguous_revision",
  "out_of_scope",
  "unsupported_action",
])

/**
 * The model is never allowed to emit a whole graph — only an ops batch, or a
 * decline (`04-agent.md` §2's "거절 채널이 왜 필요한가"). A zod discriminated
 * union on `kind` so structured-output/tool-call constrained decoding can
 * only ever produce one branch's fields at a time: the "ops" branch has room
 * for nothing but `PatchOp[]`, and the "decline" branch has room for nothing
 * but a reason code + a message — **neither branch has a field a whole
 * `SceneGraph` could fit into**, which is the structural guarantee the
 * original ops-only design existed for and that this change must not
 * weaken. See `revise-scene.ts` for how each branch is handled and the
 * report for why `userMessage` prefers the model's own wording over the
 * canned `reason-codes.ts` message when it's usable.
 */
export const ReviseSceneOutputSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("ops"),
    ops: z.array(PatchOpSchema).min(1),
  }),
  z.object({
    kind: z.literal("decline"),
    reasonCode: ReviseSceneDeclineReasonCodeSchema,
    userMessage: z.string().min(1),
  }),
])
export type ReviseSceneOutput = z.infer<typeof ReviseSceneOutputSchema>

// ---------------------------------------------------------------------------
// Compile-time drift check: PatchOpSchema's inferred type must match the
// real `PatchOp` union exactly (both directions), not just be assignable to
// it. If `patch.ts`'s `PatchOp` union changes shape without this file being
// updated, this line fails to typecheck instead of silently accepting a
// stale/incompatible schema.
// ---------------------------------------------------------------------------

type AssertExactType<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false

/**
 * Fails to typecheck if `PatchOpSchema`'s inferred type and the real
 * `PatchOp` union ever disagree — exported (not just declared) so nothing
 * can tree-shake the check away, and referenced nowhere else on purpose.
 * This also covers the "ops" branch of `ReviseSceneOutputSchema`, which is
 * built directly from `PatchOpSchema`.
 */
export const assertPatchOpSchemaMatchesPatchOp: AssertExactType<PatchOpInput, PatchOp> = true

/**
 * Fails to typecheck if the "decline" branch's `reasonCode` enum and
 * `ReviseSceneDeclineReasonCode` (itself derived from `@previz/scene-graph`'s
 * `ReasonCode`) ever disagree — e.g. if `ReasonCode` gains or loses one of
 * the three decline-eligible codes without this schema being updated to
 * match.
 */
export const assertDeclineReasonCodeSchemaMatchesType: AssertExactType<
  z.infer<typeof ReviseSceneDeclineReasonCodeSchema>,
  ReviseSceneDeclineReasonCode
> = true

