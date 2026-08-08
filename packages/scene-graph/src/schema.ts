/**
 * Zod schemas + inferred types for the Previz Studio scene graph contract.
 *
 * Source of truth: `docs/architecture/01-scene-graph.md`. If the schema and
 * the doc ever disagree, the doc wins and this file is out of date.
 *
 * Layering (see `validate.ts` for the full explanation):
 * - This file encodes *shape*: field presence, primitive types, closed
 *   literal/enum sets, discriminated unions, and the numeric/length bounds
 *   that the doc's §2 type block spells out inline (e.g. `fovDeg 20..75`,
 *   `heightM 1.4..2.1`, `durationSec >= 1.0`, and the I-1..I-5/I-9 bounds).
 *   None of this changes the *inferred* TS type vs. the doc — `.min()` /
 *   `.max()` on an array still infers as `T[]`, a literal union still infers
 *   as that literal union — it only adds runtime enforcement.
 * - Relational invariants that cannot be expressed on a single field in
 *   isolation (shot contiguity, beat-in-shot bounds, per-actor beat overlap,
 *   dangling references, colorTag uniqueness, coordinate bounds on the
 *   *subset* of Vec3 fields that represent positions) live in `validate.ts`
 *   as explicit stage-2 checks instead.
 */

import { z } from "zod"

export const SCENE_GRAPH_VERSION = "0.1"

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

export const Vec3Schema = z.tuple([z.number(), z.number(), z.number()])
export type Vec3 = z.infer<typeof Vec3Schema>

/** `#rgb`, `#rgba`, `#rrggbb`, or `#rrggbbaa` — matches CSS hex color forms. */
const HEX_PATTERN =
  /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/

export type Hex = `#${string}`

export const HexSchema = z
  .string()
  .regex(
    HEX_PATTERN,
    "Hex color must be `#rgb`, `#rgba`, `#rrggbb`, or `#rrggbbaa`."
  )
  .transform((value): Hex => value as Hex)

export const ActorIdSchema = z.enum(["actor_a", "actor_b"])
export type ActorId = z.infer<typeof ActorIdSchema>

export const ColorKeySchema = z.enum([
  "red",
  "blue",
  "amber",
  "green",
  "violet",
  "cyan",
])
export type ColorKey = z.infer<typeof ColorKeySchema>

/**
 * Fixed ColorKey -> Hex mapping (F-PS-006). Colors are chosen to be
 * distinguishable from one another; per F-PS-006 the UI must never rely on
 * color alone (actor.label carries the accessible text/pattern identifier).
 */
export const COLOR_TAGS: Record<ColorKey, Hex> = {
  red: "#E5484D",
  blue: "#0091FF",
  amber: "#F5A623",
  green: "#30A46C",
  violet: "#8E4EC6",
  cyan: "#00A2C7",
}

/** The 5 supported Beat actions (I-9). */
export const ACTION_VOCABULARY = [
  "idle",
  "walk",
  "look_at",
  "point",
  "sit",
] as const

export const BeatActionSchema = z.enum(ACTION_VOCABULARY)
export type BeatAction = z.infer<typeof BeatActionSchema>

// ---------------------------------------------------------------------------
// Ref
// ---------------------------------------------------------------------------

export const RefSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("actor"), ref: ActorIdSchema }),
  z.object({ kind: z.literal("prop"), ref: z.string().min(1) }),
  z.object({ kind: z.literal("point"), at: Vec3Schema }),
])
export type Ref = z.infer<typeof RefSchema>

// ---------------------------------------------------------------------------
// Meta / Environment
// ---------------------------------------------------------------------------

export const MetaSchema = z.object({
  title: z.string().min(1),
  /** User's original text. `applyPatch` must never overwrite this (I-11-adjacent rule in §4). */
  sourcePrompt: z.string().min(1),
  aspect: z.literal("9:16"),
  fps: z.literal(24),
  /** I-2: 5..15 (inclusive). Must also equal the sum of shot durations — see I-6 in validate.ts. */
  totalDurationSec: z.number().min(5).max(15),
  mood: z.string().optional(),
})
export type Meta = z.infer<typeof MetaSchema>

export const EnvironmentPresetSchema = z.enum([
  "interior",
  "exterior",
  "abstract",
])

export const EnvironmentSchema = z.object({
  preset: EnvironmentPresetSchema,
  ground: z.object({
    size: z.number().positive(),
    color: HexSchema,
  }),
  lighting: z.object({
    ambient: z.number().min(0).max(1),
    key: z.object({
      intensity: z.number().min(0),
      azimuthDeg: z.number(),
      elevationDeg: z.number(),
    }),
  }),
})
export type Environment = z.infer<typeof EnvironmentSchema>

// ---------------------------------------------------------------------------
// Actor / Prop
// ---------------------------------------------------------------------------

export const ActorLabelSchema = z.enum(["A", "B"])

export const ActorSchema = z.object({
  /** I-11: immutable for the lifetime of the project. */
  id: ActorIdSchema,
  name: z.string().min(1),
  label: ActorLabelSchema,
  colorTag: z.object({
    key: ColorKeySchema,
    hex: HexSchema,
  }),
  heightM: z.number().min(1.4).max(2.1),
  start: z.object({
    position: Vec3Schema,
    rotationY: z.number(),
  }),
})
export type Actor = z.infer<typeof ActorSchema>

export const PropKindSchema = z.enum(["box", "cylinder", "sphere", "plane"])

export const PropSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: PropKindSchema,
  /** Interpreted per `kind`: box=whd, cylinder=[r,h,r], sphere=[r,r,r], plane=[w,1,d]. */
  size: Vec3Schema,
  position: Vec3Schema,
  rotationY: z.number(),
  color: HexSchema,
})
export type Prop = z.infer<typeof PropSchema>

// ---------------------------------------------------------------------------
// Camera
// ---------------------------------------------------------------------------

export const CameraFramingSchema = z.enum([
  "wide",
  "medium",
  "close",
  "over_shoulder",
  "low",
  "high",
])

export const CameraMoveSchema = z.enum([
  "static",
  "dolly_in",
  "dolly_out",
  "pan",
  "orbit",
  "handheld",
])

export const CameraEasingSchema = z.enum(["linear", "ease_in_out"])

export const CameraPoseSchema = z.object({
  position: Vec3Schema,
  lookAt: Vec3Schema,
  fovDeg: z.number().min(20).max(75),
})
export type CameraPose = z.infer<typeof CameraPoseSchema>

/**
 * Cumulative *manual* camera displacement, in the derived pose's own basis
 * (§4's `nudge_camera`). Stored in meters, never in world coordinates, so it
 * survives re-derivation: when a shot's camera is recomputed from
 * `framing`/`move`/`subject` (because the subject moved, or the intent
 * changed), the offset is re-applied on top of the *fresh* base pose rather
 * than being erased.
 *
 * This is what lets manual adjustment and auto-tracking coexist. Before this
 * field existed, a `nudge_camera` was baked into `camera.start` and dropped;
 * the next patch that re-derived the same shot silently reverted the user's
 * adjustment (see `tests/patch.test.ts`'s "manual camera offset persists
 * across turns" suite for the measured before/after).
 *
 * The axes match `nudge_camera`'s exactly: `forward` is `in`/`out` along the
 * view direction, `right` is `right`/`left` along horizontal camera-right,
 * `up` is `up`/`down` along world +Y.
 */
export const CameraOffsetSchema = z.object({
  forward: z.number(),
  right: z.number(),
  up: z.number(),
})
export type CameraOffset = z.infer<typeof CameraOffsetSchema>

/**
 * `end` is required whenever `move !== "static"` (§2, "왜 framing/move와
 * CameraPose를 둘 다 저장하나"). This rule isn't one of the 12 numbered
 * invariants in §0, but it's load-bearing structure from §2, so it's
 * enforced here at the schema level rather than skipped.
 *
 * Storage invariant: `start`/`end` are always
 * `resolveCamera(framing, move, subject)` **plus** `offset`. Both halves are
 * kept so the numeric poses stay readable by the runtime/export/validator
 * without re-deriving, while remaining fully recomputable from intent.
 */
export const CameraSchema = z
  .object({
    framing: CameraFramingSchema,
    subject: RefSchema,
    move: CameraMoveSchema,
    easing: CameraEasingSchema,
    start: CameraPoseSchema,
    end: CameraPoseSchema.optional(),
    /** Absent means "no manual adjustment" — the poses are purely derived. */
    offset: CameraOffsetSchema.optional(),
  })
  .superRefine((camera, ctx) => {
    if (camera.move !== "static" && !camera.end) {
      ctx.addIssue({
        code: "custom",
        path: ["end"],
        message: 'camera.end is required when camera.move is not "static".',
      })
    }
  })
export type Camera = z.infer<typeof CameraSchema>

// ---------------------------------------------------------------------------
// Beat / BeatParams
// ---------------------------------------------------------------------------

export const BeatParamsSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("idle") }),
  z.object({
    action: z.literal("walk"),
    to: Vec3Schema,
    speedMps: z.number().positive().optional(),
  }),
  z.object({ action: z.literal("look_at"), target: RefSchema }),
  z.object({ action: z.literal("point"), target: RefSchema }),
  z.object({ action: z.literal("sit"), target: RefSchema.optional() }),
])
export type BeatParams = z.infer<typeof BeatParamsSchema>

/**
 * `Beat.action` duplicates the discriminant already carried by
 * `Beat.params.action` (see §2). The doc doesn't spell out what happens if
 * they disagree, so this is a self-imposed consistency check, not one of
 * the 12 numbered invariants — flagged in the implementation report as a
 * likely spec gap.
 */
export const BeatSchema = z
  .object({
    id: z.string().min(1),
    actorId: ActorIdSchema,
    action: BeatActionSchema,
    /** Absolute time, not shot-relative (§2). */
    startSec: z.number().min(0),
    durationSec: z.number().positive(),
    params: BeatParamsSchema,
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
export type Beat = z.infer<typeof BeatSchema>

// ---------------------------------------------------------------------------
// Shot
// ---------------------------------------------------------------------------

export const ShotSchema = z.object({
  id: z.string().min(1),
  /** 0-based, must match the shot's position in `shots` (I-6, normalized by `normalize()`). */
  index: z.number().int().min(0),
  startSec: z.number().min(0),
  durationSec: z.number().min(1),
  camera: CameraSchema,
  beats: z.array(BeatSchema),
})
export type Shot = z.infer<typeof ShotSchema>

// ---------------------------------------------------------------------------
// SceneGraph
// ---------------------------------------------------------------------------

export const SceneGraphSchema = z.object({
  schemaVersion: z.literal(SCENE_GRAPH_VERSION),
  id: z.string().min(1),
  meta: MetaSchema,
  environment: EnvironmentSchema,
  /** I-4: 1..2. */
  actors: z.array(ActorSchema).min(1).max(2),
  /** I-5: 0..5. */
  props: z.array(PropSchema).min(0).max(5),
  /** I-3: 1..3, continuous & non-overlapping — see I-6 in validate.ts. */
  shots: z.array(ShotSchema).min(1).max(3),
})
export type SceneGraph = z.infer<typeof SceneGraphSchema>
