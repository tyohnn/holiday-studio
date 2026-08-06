/**
 * `SceneDraft` — the LLM-facing structured output (04-agent.md §1). It is
 * `SceneGraph` minus everything `materialize()` (see `materialize.ts`) can
 * compute: ids, labels, colorTags, camera numerics, absolute shot/beat
 * timing, and the two project-wide constants (`aspect`, `fps`). The LLM
 * states *intent*; `materialize()` turns that intent into a valid,
 * deterministic `SceneGraph`.
 *
 * `actors`/`props`/`shots` are deliberately **open-length** here — no
 * `.max()` the way `SceneGraphSchema` has. This is not an oversight, it is
 * the point (`01-scene-graph.md` §0, "축소가 일어나는 층은 두 개다"):
 * `ActorId` is a closed 2-value enum (`"actor_a" | "actor_b"`), so
 * `SceneGraph` cannot even *represent* a 3rd actor. If this schema capped
 * `actors` at 2, "네 명의 친구" (P-09) would have nowhere to go but a
 * zod parse error, with no chance to explain to the user what got dropped
 * and why. Letting the draft carry an open actor list and reducing it
 * deterministically inside `materialize()` (emitting a `ClampReport`, D-08)
 * is what makes actor-count clamping possible at all. `props`/`shots` are
 * left open-length too, mainly so `materialize()` can build one full
 * candidate `SceneGraph` and then hand shot-merge/prop-drop entirely to the
 * existing graph-level `clamp()` (§0's second layer) instead of
 * re-implementing that logic here — see `materialize.ts`'s file header.
 */

import { z } from "zod"
import {
  BeatActionSchema,
  CameraEasingSchema,
  CameraFramingSchema,
  CameraMoveSchema,
  EnvironmentPresetSchema,
  HexSchema,
  PropKindSchema,
  Vec3Schema,
} from "./schema.js"

// ---------------------------------------------------------------------------
// Shared primitives
// ---------------------------------------------------------------------------

/**
 * Ground-plane coordinate, `[x, z]` — no `y`. Actors and props live on the
 * ground (§1: `y = 0` is the ground plane); `materialize()` lifts this to
 * `[x, 0, z]`. Bounded to I-12's `|x|, |z| <= 20` up front so an
 * out-of-range draft fails fast at the schema boundary instead of
 * surfacing as a confusing post-materialize `validation_failed`.
 */
export const GroundVec2Schema = z.tuple([
  z.number().min(-20).max(20),
  z.number().min(-20).max(20),
])
export type GroundVec2 = z.infer<typeof GroundVec2Schema>

/**
 * A draft-stage reference: "by draft index or name, not by an id that
 * doesn't exist yet" (task spec). Indices are 0-based positions into the
 * *original* `draft.actors` / `draft.props` array; names match `.name`
 * exactly (first match wins — see `materialize.ts`'s resolution comment).
 */
export const DraftActorRefSchema = z.union([z.number().int().min(0), z.string().min(1)])
export type DraftActorRef = z.infer<typeof DraftActorRefSchema>

export const DraftRefSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("actor"), ref: DraftActorRefSchema }),
  z.object({ kind: z.literal("prop"), ref: DraftActorRefSchema }),
  z.object({ kind: z.literal("point"), at: GroundVec2Schema }),
])
export type DraftRef = z.infer<typeof DraftRefSchema>

// ---------------------------------------------------------------------------
// Meta / Environment
// ---------------------------------------------------------------------------

/**
 * Deliberately just `title`/`mood`. `totalDurationSec` is derived from the
 * sum of shot durations (materialize step 4) and `aspect`/`fps` are fixed
 * project constants (§2) — none of the three belong in model output.
 */
export const DraftMetaSchema = z.object({
  title: z.string().min(1),
  mood: z.string().optional(),
})
export type DraftMeta = z.infer<typeof DraftMetaSchema>

export const DraftTimeOfDaySchema = z.enum(["dawn", "day", "dusk", "night"])
export type DraftTimeOfDay = z.infer<typeof DraftTimeOfDaySchema>

export const DraftBrightnessSchema = z.enum(["dim", "normal", "bright"])
export type DraftBrightness = z.infer<typeof DraftBrightnessSchema>

/**
 * `Environment.ground`/`Environment.lighting` are fully numeric render
 * settings (size, color, ambient, key light intensity/azimuth/elevation) —
 * asking an LLM to invent those numbers directly is exactly the kind of
 * computation 04-agent.md §1 says to keep out of the model's hands. The
 * draft instead carries `preset` (which already existed on the graph) plus
 * two optional *coarse* hints:
 *   - `timeOfDay` — shifts the key light's elevation and a brightness
 *     scale toward what "night" vs "day" implies.
 *   - `brightness` — a coarse multiplier on top of the preset's baseline.
 * `materialize()` looks these up in a small per-preset default table
 * (see `materialize.ts`) rather than resolving them from free numbers.
 */
export const DraftEnvironmentSchema = z.object({
  preset: EnvironmentPresetSchema,
  timeOfDay: DraftTimeOfDaySchema.optional(),
  brightness: DraftBrightnessSchema.optional(),
})
export type DraftEnvironment = z.infer<typeof DraftEnvironmentSchema>

// ---------------------------------------------------------------------------
// Actor / Prop
// ---------------------------------------------------------------------------

export const DraftActorSchema = z.object({
  name: z.string().min(1),
  /** Ground-plane position (§1: `y = 0`). `materialize()` lifts to `[x, 0, z]`. */
  groundPosition: GroundVec2Schema,
  /** Degrees; `rotationY = 0` faces `+Z` (§1). Defaults to 0 when omitted. */
  facingDeg: z.number().optional(),
  /** I-2-adjacent bound from §2 (`heightM 1.4..2.1`). Defaults to 1.7 (§1's table). */
  heightM: z.number().min(1.4).max(2.1).optional(),
})
export type DraftActor = z.infer<typeof DraftActorSchema>

export const DraftPropSchema = z.object({
  name: z.string().min(1),
  kind: PropKindSchema,
  /** Same kind-dependent interpretation as `Prop.size` (§2) — passed through unchanged. */
  size: Vec3Schema,
  groundPosition: GroundVec2Schema,
  rotationDeg: z.number().optional(),
  color: HexSchema.optional(),
})
export type DraftProp = z.infer<typeof DraftPropSchema>

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------

/**
 * `framing`/`move`/`subject` are intent, exactly as on the graph (§2's "왜
 * framing/move와 CameraPose를 둘 다 저장하나"). `easing` is optional here —
 * a purely presentational nicety the model rarely has an informed opinion
 * about; `materialize()` defaults it from `move` (see `materialize.ts`).
 * `start`/`end` (`CameraPose`) do not exist on the draft at all: those are
 * exactly the "카메라 위치·시선 벡터" §1 says the LLM must never produce
 * directly, and `resolveCamera` fills them in.
 */
export const DraftCameraSchema = z.object({
  framing: CameraFramingSchema,
  move: CameraMoveSchema,
  subject: DraftRefSchema,
  easing: CameraEasingSchema.optional(),
})
export type DraftCamera = z.infer<typeof DraftCameraSchema>

// ---------------------------------------------------------------------------
// Beat
// ---------------------------------------------------------------------------

export const DraftBeatParamsSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("idle") }),
  z.object({
    action: z.literal("walk"),
    to: GroundVec2Schema,
    speedMps: z.number().positive().optional(),
  }),
  z.object({ action: z.literal("look_at"), target: DraftRefSchema }),
  z.object({ action: z.literal("point"), target: DraftRefSchema }),
  z.object({ action: z.literal("sit"), target: DraftRefSchema.optional() }),
])
export type DraftBeatParams = z.infer<typeof DraftBeatParamsSchema>

/**
 * No `startSec`/`durationSec` — those are exactly what 04-agent.md §1's
 * table lists as `materialize()`'s job ("beat의 action·대상·샷 내 상대
 * 순서" is what the model gives; "절대 startSec, 샷 구간 안으로의 배치" is
 * what `materialize()` computes). `order` is the beat's relative position
 * among its *own actor's* beats within this shot — see `materialize.ts`'s
 * beat-packing comment for exactly how it becomes absolute timing.
 */
export const DraftBeatSchema = z
  .object({
    actorRef: DraftActorRefSchema,
    action: BeatActionSchema,
    params: DraftBeatParamsSchema,
    /** 0-based relative order within the shot (per actor — see materialize.ts). */
    order: z.number().int().min(0),
  })
  .superRefine((beat, ctx) => {
    if (beat.action !== beat.params.action) {
      ctx.addIssue({
        code: "custom",
        path: ["params", "action"],
        message: `beat.action ("${beat.action}") must match beat.params.action ("${beat.params.action}").`,
      })
    }
  })
export type DraftBeat = z.infer<typeof DraftBeatSchema>

// ---------------------------------------------------------------------------
// Shot
// ---------------------------------------------------------------------------

/**
 * No `id`, `index`, or `startSec` — assigned by `materialize()` (step 4).
 */
export const DraftShotSchema = z.object({
  durationSec: z.number().min(1),
  camera: DraftCameraSchema,
  beats: z.array(DraftBeatSchema).default([]),
})
export type DraftShot = z.infer<typeof DraftShotSchema>

// ---------------------------------------------------------------------------
// SceneDraft
// ---------------------------------------------------------------------------

export const SceneDraftSchema = z.object({
  meta: DraftMetaSchema,
  environment: DraftEnvironmentSchema,
  /** Open-length by design — see file header. At least 1 (I-4's floor). */
  actors: z.array(DraftActorSchema).min(1),
  /** Open-length by design — see file header. `clamp()` drops down to 5. */
  props: z.array(DraftPropSchema).default([]),
  /** Open-length by design — see file header. At least 1 (I-3's floor). */
  shots: z.array(DraftShotSchema).min(1),
})
export type SceneDraft = z.infer<typeof SceneDraftSchema>
