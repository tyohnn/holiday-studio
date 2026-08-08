/**
 * `materialize(draft, params)` — the pure, deterministic function from
 * 04-agent.md §1 that turns a `SceneDraft` (LLM intent) into a validated
 * `SceneGraph`:
 *
 *   prompt --LLM--> SceneDraft --materialize()--> SceneGraph --clamp()--> validate()
 *
 * Pipeline, in order:
 *   1. Reduce `draft.actors` to at most 2 (least-involved dropped, repoint
 *      dangling refs) — this is the "draft-layer" clamp from
 *      `01-scene-graph.md` §0; it exists here and not in `clamp.ts` because
 *      `ActorId` is a closed 2-value enum and a `SceneGraph` literally
 *      cannot represent a 3rd actor. Emits a `ClampReport` (reusing
 *      `clamp.ts`'s `"actors_dropped"` rule/shape).
 *   2. Resolve every `DraftRef`/`actorRef` (index-or-name) against the
 *      *reduced* actor set and the (unreduced) prop set, assign
 *      `actor.id`/`label`/`colorTag` and `prop.id`.
 *   3. Build shots: resolve camera numerics via the existing
 *      `resolveCamera`, pack beat `order` into absolute timing (see
 *      `packBeats` below), compute `shot.index`/`startSec`.
 *   4. Assemble one candidate `SceneGraph` — still possibly over the
 *      graph-level bounds (shots > 3, props > 5, duration outside
 *      [5, 15]) if the draft carried that much.
 *   5. Run the existing `clamp()` on that candidate. This is *reused*, not
 *      reimplemented: shot-merge, prop-drop, and duration-scaling are
 *      exactly `clamp.ts`'s job once the shape is a real `SceneGraph`, and
 *      its `actors_dropped` rule is left as the pure duplicate-id defense
 *      `clamp.ts`'s header already documents (a no-op here in practice,
 *      since step 1 already guarantees <= 2 unique actor ids).
 *   6. Run `validate()`. Only a `{ ok: true, graph, reports }` graph is
 *      ever returned — any failure (dangling reference, or a
 *      still-invalid graph after clamp) returns a reason code and no
 *      graph at all (D-08 / F-PS-002's "invalid graph는 runtime에
 *      전달되지 않는다").
 *
 * `materialize` takes `id` and `sourcePrompt` as explicit params rather
 * than generating/echoing them itself, for two different reasons:
 *   - `id` (the graph snapshot id, §2: "버전마다 새로 발급") would require
 *     either an impure `crypto.randomUUID()` call (breaking determinism,
 *     D-04) or reuse of `version.ts`'s existing pattern of accepting
 *     caller-supplied ids so the function stays pure and testable-by-
 *     equality.
 *   - `sourcePrompt` (§2: "사용자 원문. 절대 덮어쓰지 않는다") is the
 *     user's raw prompt text — the *input* to the `plan_scene` tool that
 *     calls `materialize`, not a field 04-agent.md's `SceneDraft` table
 *     lists as either LLM output or a computable value. Letting the draft
 *     schema carry it back out would risk exactly the LLM-echoes-it-wrong
 *     failure mode I-11's "절대 덮어쓰지 않는다" rule exists to prevent
 *     for `actor.id`. This is flagged in the implementation report as an
 *     underspecified corner of 04-agent.md §1.
 */

import { clamp, type ClampReport } from "./clamp"
import type {
  DraftActor,
  DraftActorRef,
  DraftBeat,
  DraftBrightness,
  DraftEnvironment,
  DraftProp,
  DraftRef,
  DraftShot,
  DraftTimeOfDay,
  SceneDraft,
} from "./draft"
import { resolveCamera } from "./camera"
import {
  COLOR_TAGS,
  SCENE_GRAPH_VERSION,
  type ActorId,
  type Actor,
  type Beat,
  type BeatParams,
  type Camera,
  type CameraPose,
  type ColorKey,
  type Environment,
  type Hex,
  type Prop,
  type Ref,
  type SceneGraph,
  type Shot,
} from "./schema"
import { type ReasonCode, type ValidationIssue, validate } from "./validate"

export type MaterializeParams = {
  /** Graph snapshot id (§2). Caller-supplied — see file header. */
  id: string
  /** User's original prompt text (§2's `meta.sourcePrompt`). Caller-supplied — see file header. */
  sourcePrompt: string
}

export type MaterializeResult =
  | { ok: true; graph: SceneGraph; reports: ClampReport[] }
  | { ok: false; reason: ReasonCode; message: string; issues?: ValidationIssue[] }

// ---------------------------------------------------------------------------
// Environment defaults (draft coarse hints -> full numeric Environment)
// ---------------------------------------------------------------------------

type EnvironmentPreset = Environment["preset"]

/**
 * Per-preset baseline `ground`/`lighting`. Chosen to be reasonable-looking
 * defaults for each preset, not derived from anything in the draft —
 * `timeOfDay`/`brightness` scale on top of these (below).
 */
const ENVIRONMENT_BASE: Record<
  EnvironmentPreset,
  {
    ground: { size: number; color: Hex }
    lighting: {
      ambient: number
      key: { intensity: number; azimuthDeg: number; elevationDeg: number }
    }
  }
> = {
  interior: {
    ground: { size: 8, color: "#3A3A3A" },
    lighting: {
      ambient: 0.35,
      key: { intensity: 0.8, azimuthDeg: 45, elevationDeg: 55 },
    },
  },
  exterior: {
    ground: { size: 14, color: "#2B2F36" },
    lighting: {
      ambient: 0.3,
      key: { intensity: 1.0, azimuthDeg: 200, elevationDeg: 45 },
    },
  },
  abstract: {
    ground: { size: 10, color: "#1A1A1A" },
    lighting: {
      ambient: 0.4,
      key: { intensity: 0.9, azimuthDeg: 120, elevationDeg: 50 },
    },
  },
}

/** Key light elevation per `timeOfDay` — lower sun angle at dawn/dusk, "below" for night. */
const TIME_OF_DAY_ELEVATION_DEG: Record<DraftTimeOfDay, number> = {
  dawn: 15,
  day: 55,
  dusk: 15,
  night: -10,
}

/** Multiplies both `ambient` and `key.intensity` — coarse, not physically modeled. */
const TIME_OF_DAY_LIGHT_SCALE: Record<DraftTimeOfDay, number> = {
  dawn: 0.8,
  day: 1.0,
  dusk: 0.7,
  night: 0.4,
}

const BRIGHTNESS_SCALE: Record<DraftBrightness, number> = {
  dim: 0.6,
  normal: 1.0,
  bright: 1.4,
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function materializeEnvironment(draft: DraftEnvironment): Environment {
  const base = ENVIRONMENT_BASE[draft.preset]
  const timeScale = draft.timeOfDay ? TIME_OF_DAY_LIGHT_SCALE[draft.timeOfDay] : 1
  const brightnessScale = draft.brightness ? BRIGHTNESS_SCALE[draft.brightness] : 1
  const elevationDeg = draft.timeOfDay
    ? TIME_OF_DAY_ELEVATION_DEG[draft.timeOfDay]
    : base.lighting.key.elevationDeg

  return {
    preset: draft.preset,
    ground: base.ground,
    lighting: {
      ambient: clamp01(base.lighting.ambient * timeScale * brightnessScale),
      key: {
        intensity: Math.max(0, base.lighting.key.intensity * timeScale * brightnessScale),
        azimuthDeg: base.lighting.key.azimuthDeg,
        elevationDeg,
      },
    },
  }
}

// ---------------------------------------------------------------------------
// Step 1: actor reduction (draft layer — see file header)
// ---------------------------------------------------------------------------

const MAX_ACTORS = 2
const DEFAULT_HEIGHT_M = 1.7
const DEFAULT_PROP_COLOR: Hex = "#8A8A8A"
/** `COLOR_TAGS`'s insertion order (red, blue, ...) taken in order — deterministic, always distinct for <= 2 actors (I-11). */
const COLOR_KEY_ORDER = Object.keys(COLOR_TAGS) as ColorKey[]
const ACTOR_LABELS = ["A", "B"] as const

type ActorReduction = {
  /** Surviving draft actors, in original-index order. */
  survivors: { actor: DraftActor; originalIndex: number }[]
  /** Every original index (survivor or dropped) -> the final `ActorId` it materializes to. Dropped actors point at the primary survivor. */
  finalIdByOriginalIndex: Map<number, ActorId>
  report: ClampReport | null
}

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180
}

/** Resolves a `DraftActorRef` (index or name) to an index into `actors`, or `null` if it doesn't match anything. */
function resolveActorRefToOriginalIndex(
  ref: DraftActorRef,
  actors: readonly DraftActor[]
): number | null {
  if (typeof ref === "number") {
    return ref >= 0 && ref < actors.length ? ref : null
  }
  const index = actors.findIndex((a) => a.name === ref)
  return index === -1 ? null : index
}

function reduceActors(draft: SceneDraft): ActorReduction | { error: string } {
  const actors = draft.actors

  // Count beat involvement per original actor index. A dangling actorRef
  // here is a real draft error, not something to silently ignore — surface
  // it immediately so the caller gets a clear reason instead of the
  // reduction quietly under-counting that actor's involvement.
  const beatCounts = new Map<number, number>()
  for (const shot of draft.shots) {
    for (const beat of shot.beats) {
      const index = resolveActorRefToOriginalIndex(beat.actorRef, actors)
      if (index === null) {
        return { error: `beat.actorRef "${String(beat.actorRef)}"이(가) 어떤 배우도 가리키지 않습니다.` }
      }
      beatCounts.set(index, (beatCounts.get(index) ?? 0) + 1)
    }
  }

  if (actors.length <= MAX_ACTORS) {
    const finalIdByOriginalIndex = new Map<number, ActorId>()
    actors.forEach((_, i) => {
      const id = i === 0 ? "actor_a" : "actor_b"
      finalIdByOriginalIndex.set(i, id)
    })
    return {
      survivors: actors.map((actor, originalIndex) => ({ actor, originalIndex })),
      finalIdByOriginalIndex,
      report: null,
    }
  }

  const beforeCount = actors.length
  // Same ranking rule as clamp.ts's clampActors: fewest beats first, tie
  // broken by (ascending) original array index -> earlier-ranked entries
  // are dropped first.
  const ranked = actors
    .map((actor, originalIndex) => ({
      actor,
      originalIndex,
      beats: beatCounts.get(originalIndex) ?? 0,
    }))
    .sort((x, y) => x.beats - y.beats || x.originalIndex - y.originalIndex)

  const dropCount = actors.length - MAX_ACTORS
  const droppedIndices = new Set(ranked.slice(0, dropCount).map((r) => r.originalIndex))
  const survivors = actors
    .map((actor, originalIndex) => ({ actor, originalIndex }))
    .filter((entry) => !droppedIndices.has(entry.originalIndex))
  const droppedActors = actors.filter((_, i) => droppedIndices.has(i))

  // Redirect target: surviving actor with the most beats (mirrors
  // clamp.ts's clampActors), falling back to the first survivor.
  const primarySurvivor = [...survivors].sort(
    (x, y) => (beatCounts.get(y.originalIndex) ?? 0) - (beatCounts.get(x.originalIndex) ?? 0)
  )[0]
  if (!primarySurvivor) {
    return { error: "배우를 2명 이하로 줄인 후 남는 배우가 없습니다." }
  }

  const finalIdByOriginalIndex = new Map<number, ActorId>()
  survivors.forEach((entry, i) => {
    finalIdByOriginalIndex.set(entry.originalIndex, i === 0 ? "actor_a" : "actor_b")
  })
  const primaryFinalId = finalIdByOriginalIndex.get(primarySurvivor.originalIndex)
  if (!primaryFinalId) {
    return { error: "배우를 2명 이하로 줄인 후 남는 배우가 없습니다." }
  }
  for (const index of droppedIndices) {
    finalIdByOriginalIndex.set(index, primaryFinalId)
  }

  return {
    survivors,
    finalIdByOriginalIndex,
    report: {
      rule: "actors_dropped",
      before: beforeCount,
      after: survivors.length,
      humanMessage: `배우가 ${beforeCount}명이라 대사·행동 비중이 가장 적은 ${droppedActors
        .map((a) => a.name)
        .join(", ")}(을)를 제외하고 ${survivors.length}명으로 줄였습니다.`,
    },
  }
}

// ---------------------------------------------------------------------------
// Step 2: build final Actor[] / Prop[]
// ---------------------------------------------------------------------------

function materializeActors(reduction: ActorReduction): Actor[] {
  return reduction.survivors.map(({ actor }, i) => {
    const colorKey = COLOR_KEY_ORDER[i] ?? COLOR_KEY_ORDER[0]
    // COLOR_KEY_ORDER always has >= 2 entries (see schema.ts's COLOR_TAGS),
    // and `survivors.length <= MAX_ACTORS === 2`, so this fallback never
    // actually triggers — it exists only to keep `colorKey` non-optional
    // for strict TS without a non-null assertion.
    const key: ColorKey = colorKey ?? "red"
    return {
      id: i === 0 ? "actor_a" : "actor_b",
      name: actor.name,
      label: ACTOR_LABELS[i] ?? "A",
      colorTag: { key, hex: COLOR_TAGS[key] },
      heightM: actor.heightM ?? DEFAULT_HEIGHT_M,
      start: {
        position: [actor.groundPosition[0], 0, actor.groundPosition[1]],
        rotationY: degToRad(actor.facingDeg ?? 0),
      },
    }
  })
}

function materializeProps(draftProps: readonly DraftProp[]): Prop[] {
  return draftProps.map((prop, i) => ({
    id: `prop_${i + 1}`,
    name: prop.name,
    kind: prop.kind,
    size: prop.size,
    position: [prop.groundPosition[0], 0, prop.groundPosition[1]],
    rotationY: degToRad(prop.rotationDeg ?? 0),
    color: prop.color ?? DEFAULT_PROP_COLOR,
  }))
}

// ---------------------------------------------------------------------------
// Ref resolution (DraftRef -> Ref)
// ---------------------------------------------------------------------------

type RefResolver = (ref: DraftRef) => { ok: true; ref: Ref } | { ok: false; message: string }

function makeRefResolver(
  finalIdByOriginalIndex: Map<number, ActorId>,
  draftActors: readonly DraftActor[],
  propIdByOriginalIndex: Map<number, string>,
  draftProps: readonly DraftProp[]
): RefResolver {
  return (ref: DraftRef) => {
    if (ref.kind === "point") {
      return { ok: true, ref: { kind: "point", at: [ref.at[0], 0, ref.at[1]] } }
    }
    if (ref.kind === "actor") {
      const index = resolveActorRefToOriginalIndex(ref.ref, draftActors)
      const finalId = index === null ? undefined : finalIdByOriginalIndex.get(index)
      if (finalId === undefined) {
        return {
          ok: false,
          message: `참조 "${String(ref.ref)}"이(가) 어떤 배우도 가리키지 않습니다.`,
        }
      }
      return { ok: true, ref: { kind: "actor", ref: finalId } }
    }
    // ref.kind === "prop"
    const index = resolveActorRefToOriginalIndex(ref.ref, draftProps)
    const propId = index === null ? undefined : propIdByOriginalIndex.get(index)
    if (propId === undefined) {
      return {
        ok: false,
        message: `참조 "${String(ref.ref)}"이(가) 어떤 소품도 가리키지 않습니다.`,
      }
    }
    return { ok: true, ref: { kind: "prop", ref: propId } }
  }
}

// ---------------------------------------------------------------------------
// Step 3: beat packing (draft order -> absolute startSec/durationSec)
// ---------------------------------------------------------------------------

type ResolvedBeat = {
  actorId: ActorId
  action: DraftBeat["action"]
  params: BeatParams
  order: number
  /** Position in the shot's original `beats` array — tie-break for a stable sort. */
  originalIndex: number
}

/**
 * Packing rule: group a shot's beats by *final* actor id (after step-1
 * redirection — see the note below), sort each actor's group by `order`
 * (ties broken by original array position for a fully deterministic
 * result), then slice the shot's `[0, durationSec)` span into
 * `group.length` equal, back-to-back segments in that order.
 *
 * This satisfies I-7 and I-8 *by construction*, not by post-hoc checking:
 * every segment is carved out of `[0, durationSec)` so it can't leave the
 * shot (I-7), and segments for the same actor are contiguous and
 * non-overlapping by definition of a partition (I-8). It also handles the
 * case where step 1 redirected two different draft actors onto the same
 * surviving `ActorId` (their beats were originally meant for two "people"
 * that no longer both exist as separate actors): grouping by *final*
 * actor id after redirection naturally merges their beats into one
 * actor's schedule and packs them without overlap, instead of producing
 * two colliding beat sets for the same id.
 *
 * Equal-length slicing is a deliberate simplicity choice over trying to
 * infer per-action durations (e.g. "walk should take longer than idle")
 * from the draft — the draft doesn't carry that intent, and inventing it
 * here would be exactly the kind of computation 04-agent.md §1 keeps out
 * of undocumented heuristics. If per-action duration hints turn out to
 * matter, they belong as an explicit (optional) `DraftBeat` field, not an
 * implicit rule in materialize.
 */
function packBeats(resolved: ResolvedBeat[], shotDurationSec: number): Omit<Beat, "id">[] {
  const byActor = new Map<ActorId, ResolvedBeat[]>()
  for (const beat of resolved) {
    const list = byActor.get(beat.actorId) ?? []
    list.push(beat)
    byActor.set(beat.actorId, list)
  }

  const out: Omit<Beat, "id">[] = []
  for (const group of byActor.values()) {
    const sorted = [...group].sort(
      (a, b) => a.order - b.order || a.originalIndex - b.originalIndex
    )
    const slice = shotDurationSec / sorted.length
    sorted.forEach((beat, i) => {
      out.push({
        actorId: beat.actorId,
        action: beat.action,
        startSec: i * slice,
        durationSec: slice,
        params: beat.params,
      })
    })
  }
  return out
}

// ---------------------------------------------------------------------------
// materialize()
// ---------------------------------------------------------------------------

function draftBeatParamsToGraphParams(
  params: DraftBeat["params"],
  resolveRef: RefResolver
): { ok: true; params: BeatParams } | { ok: false; message: string } {
  switch (params.action) {
    case "idle":
      return { ok: true, params: { action: "idle" } }
    case "walk":
      return {
        ok: true,
        params: {
          action: "walk",
          to: [params.to[0], 0, params.to[1]],
          speedMps: params.speedMps,
        },
      }
    case "look_at": {
      const resolved = resolveRef(params.target)
      if (!resolved.ok) return resolved
      return { ok: true, params: { action: "look_at", target: resolved.ref } }
    }
    case "point": {
      const resolved = resolveRef(params.target)
      if (!resolved.ok) return resolved
      return { ok: true, params: { action: "point", target: resolved.ref } }
    }
    case "sit": {
      if (!params.target) return { ok: true, params: { action: "sit" } }
      const resolved = resolveRef(params.target)
      if (!resolved.ok) return resolved
      return { ok: true, params: { action: "sit", target: resolved.ref } }
    }
  }
}

function easingFor(camera: DraftShot["camera"]): Camera["easing"] {
  if (camera.easing) return camera.easing
  // No draft opinion: "static" has no motion to ease, so "linear" is a
  // neutral no-op default; any real move defaults to the smoother
  // "ease_in_out" rather than a mechanical "linear" pan/dolly.
  return camera.move === "static" ? "linear" : "ease_in_out"
}

export function materialize(draft: SceneDraft, params: MaterializeParams): MaterializeResult {
  // --- Step 1: actor reduction --------------------------------------------
  const reduction = reduceActors(draft)
  if ("error" in reduction) {
    return { ok: false, reason: "dangling_reference", message: reduction.error }
  }

  const actors = materializeActors(reduction)
  const props = materializeProps(draft.props)
  const propIdByOriginalIndex = new Map<number, string>(
    draft.props.map((_, i) => [i, `prop_${i + 1}`])
  )

  const resolveRef = makeRefResolver(
    reduction.finalIdByOriginalIndex,
    draft.actors,
    propIdByOriginalIndex,
    draft.props
  )

  // --- Step 3: shots (beat packing only — camera intent, not numerics) ---
  // §2's ordering constraint: `resolveCamera` must run *after* every beat
  // has its final absolute `startSec`, because an actor-subject pose reads
  // the actor's position via `rootPositionAndYawAt`, which chains through
  // every one of that actor's `walk` beats *by absolute time*. Packed beats
  // are still shot-relative at this point (`packBeats` slices `[0,
  // durationSec)`), so camera numerics can't be resolved yet — only the
  // intent (`framing`/`move`/resolved `subject`) is captured here.
  const relativeShots: {
    durationSec: number
    cameraIntent: { framing: Camera["framing"]; move: Camera["move"]; subject: Ref; easing: Camera["easing"] }
    beats: Omit<Beat, "id">[]
  }[] = []
  // Graph-so-far, sufficient for actor/prop-only resolution (props, static
  // subjects) — not yet for actor-subject camera resolution, which needs
  // the final shots below.
  const graphForCamera: SceneGraph = {
    schemaVersion: SCENE_GRAPH_VERSION,
    id: params.id,
    meta: {
      title: draft.meta.title,
      sourcePrompt: params.sourcePrompt,
      aspect: "9:16",
      fps: 24,
      totalDurationSec: 5,
      mood: draft.meta.mood,
    },
    environment: materializeEnvironment(draft.environment),
    actors,
    props,
    shots: [],
  }

  for (const draftShot of draft.shots) {
    const subjectResolved = resolveRef(draftShot.camera.subject)
    if (!subjectResolved.ok) {
      return { ok: false, reason: "dangling_reference", message: subjectResolved.message }
    }

    const resolvedBeats: ResolvedBeat[] = []
    for (const [beatIndex, beat] of draftShot.beats.entries()) {
      const originalActorIndex = resolveActorRefToOriginalIndex(beat.actorRef, draft.actors)
      const finalActorId =
        originalActorIndex === null
          ? undefined
          : reduction.finalIdByOriginalIndex.get(originalActorIndex)
      if (finalActorId === undefined) {
        return {
          ok: false,
          reason: "dangling_reference",
          message: `beat.actorRef "${String(beat.actorRef)}"이(가) 어떤 배우도 가리키지 않습니다.`,
        }
      }
      const paramsResolved = draftBeatParamsToGraphParams(beat.params, resolveRef)
      if (!paramsResolved.ok) {
        return { ok: false, reason: "dangling_reference", message: paramsResolved.message }
      }
      resolvedBeats.push({
        actorId: finalActorId,
        action: beat.action,
        params: paramsResolved.params,
        order: beat.order,
        originalIndex: beatIndex,
      })
    }

    const packedBeats = packBeats(resolvedBeats, draftShot.durationSec)

    relativeShots.push({
      durationSec: draftShot.durationSec,
      cameraIntent: {
        framing: draftShot.camera.framing,
        move: draftShot.camera.move,
        subject: subjectResolved.ref,
        easing: easingFor(draftShot.camera),
      },
      // Beat ids assigned in a later pass, once every shot has a fixed
      // index — see the assembly loop below.
      beats: packedBeats.map((b) => ({ ...b, id: "" })),
    })
  }

  // --- Step 4: absolute shot startSec + beat ids + totalDurationSec ------
  // Placeholder pose — overwritten for every shot in the camera-resolution
  // pass right below. Never reaches `validate()` unresolved.
  const PLACEHOLDER_CAMERA_POSE: CameraPose = { position: [0, 0, 0], lookAt: [0, 0, 0], fovDeg: 45 }

  let cursor = 0
  let beatCounter = 0
  const shotsWithAbsoluteTiming: Shot[] = relativeShots.map((shot, shotIndex) => {
    const startSec = cursor
    cursor += shot.durationSec
    const beats: Beat[] = shot.beats.map((beat) => {
      beatCounter += 1
      return { ...beat, id: `beat_${beatCounter}`, startSec: beat.startSec + startSec }
    })
    return {
      id: `shot_${shotIndex + 1}`,
      index: shotIndex,
      startSec,
      durationSec: shot.durationSec,
      camera: {
        framing: shot.cameraIntent.framing,
        move: shot.cameraIntent.move,
        subject: shot.cameraIntent.subject,
        easing: shot.cameraIntent.easing,
        start: PLACEHOLDER_CAMERA_POSE,
      },
      beats,
    }
  })

  const graphWithAbsoluteTiming: SceneGraph = {
    ...graphForCamera,
    meta: { ...graphForCamera.meta, totalDurationSec: cursor },
    shots: shotsWithAbsoluteTiming,
  }

  // --- Step 3b (deferred): camera resolution, now that every beat has its
  // final absolute time (§2's ordering constraint — see comment above). ---
  const shots: Shot[] = graphWithAbsoluteTiming.shots.map((shot) => {
    const numerics = resolveCamera(
      { framing: shot.camera.framing, move: shot.camera.move, subject: shot.camera.subject },
      graphWithAbsoluteTiming,
      { startSec: shot.startSec, durationSec: shot.durationSec }
    )
    // `end` is omitted, not set to `undefined`, when the move is `static`.
    // Writing the key with an undefined value produces a camera whose JSON is
    // identical to a correct one but whose *key set* is not — which made a
    // no-op patch look like a real change to any deep-equality check (it is
    // what `patch.ts`'s normalize, which does omit the key, first surfaced).
    const camera: Camera = { ...shot.camera, start: numerics.start }
    if (numerics.end) camera.end = numerics.end
    else delete camera.end
    return { ...shot, camera }
  })

  const candidate: SceneGraph = { ...graphWithAbsoluteTiming, shots }

  // --- Steps 5-6: reuse the existing graph-level clamp() + validate() ----
  const clamped = clamp(candidate)
  const validated = validate(clamped.graph)
  if (!validated.valid) {
    return {
      ok: false,
      reason: "validation_failed",
      message: "장면을 만들었지만 검증을 통과하지 못했습니다.",
      issues: validated.issues,
    }
  }

  const reports: ClampReport[] = reduction.report
    ? [reduction.report, ...clamped.reports]
    : clamped.reports

  return { ok: true, graph: validated.graph, reports }
}
