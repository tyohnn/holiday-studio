/**
 * `resolveCamera` — the pure function from §2 ("왜 framing/move와
 * CameraPose를 둘 다 저장하나") that turns camera *intent* (`framing`,
 * `move`, `subject`) into numeric `CameraPose`s. Deterministic: same
 * input always produces the same output, no randomness, no reference to
 * anything outside `(intent, graph, timing)`.
 *
 * Frame: right-handed, Y-up, meters, degrees for angles (§1). Actors/props
 * face `+Z` at `rotationY = 0`.
 *
 * §2's "카메라는 그 시점의 피사체 위치로 해석한다": a `subject` that's an
 * actor is never read off `actor.start.position` (that's only where they
 * *started the scene* — actors walk, and `walk` is one of the 5 supported
 * actions). Every pose instead asks `root-timeline.ts`'s
 * `rootPositionAndYawAt` for the subject's position *at the time that pose
 * applies*, per the doc's table:
 *   - `move === "static"`'s `start` -> shot midpoint (`startSec + durationSec/2`)
 *   - any other move's `start`      -> shot start (`startSec`)
 *   - `end` (whenever it exists)    -> shot end (`startSec + durationSec`)
 * This is why `resolveCamera` takes a third `timing` argument, and why it
 * must run only after the calling pipeline (`materialize`/`normalize`) has
 * assigned every beat its final *absolute* `startSec` — `walk` beats
 * elsewhere in the graph are exactly what `rootPositionAndYawAt` chains
 * through.
 */

import type { Camera, CameraPose, Ref, SceneGraph, Vec3 } from "./schema"
import {
  add,
  length,
  rotateAroundY,
  scale,
  subtract,
  yawToForward,
} from "./internal/vec3"
import { ACTOR_LOOK_HEIGHT_RATIO, rootPositionAndYawAt } from "./root-timeline"

export type CameraIntent = {
  framing: Camera["framing"]
  move: Camera["move"]
  subject: Ref
}

/** The owning shot's timing — needed to know *when* to sample the subject's position (see file header). */
export type ShotTiming = { startSec: number; durationSec: number }

// ---------------------------------------------------------------------------
// Subject resolution
// ---------------------------------------------------------------------------

type SubjectFrame = {
  /** Ground/base anchor of the subject — used to place the camera. */
  anchor: Vec3
  /** Horizontal direction the subject faces (or `[0, 0, 1]` if undefined). */
  forward: Vec3
  /** The actual point the camera looks at (anchor lifted to eye/center height). */
  lookAt: Vec3
}

function resolveSubjectFrame(ref: Ref, graph: SceneGraph, tGlobal: number): SubjectFrame {
  if (ref.kind === "point") {
    return { anchor: ref.at, forward: [0, 0, 1], lookAt: ref.at }
  }

  if (ref.kind === "actor") {
    const actor = graph.actors.find((a) => a.id === ref.ref)
    if (!actor) {
      // Dangling references are validate()'s job (I-10), not this function's.
      // Stay pure and fall back to the world origin instead of throwing.
      return { anchor: [0, 0, 0], forward: [0, 0, 1], lookAt: [0, 0, 0] }
    }
    // §2's fix: the actor's position *at tGlobal* (chained through their
    // walk beats), not their static scene-start pose.
    const { position: anchor, rotationY } = rootPositionAndYawAt(ref.ref, tGlobal, graph)
    const lookAt: Vec3 = [
      anchor[0],
      anchor[1] + actor.heightM * ACTOR_LOOK_HEIGHT_RATIO,
      anchor[2],
    ]
    return { anchor, forward: yawToForward(rotationY), lookAt }
  }

  // kind === "prop"
  const prop = graph.props.find((p) => p.id === ref.ref)
  if (!prop) {
    return { anchor: [0, 0, 0], forward: [0, 0, 1], lookAt: [0, 0, 0] }
  }
  return {
    anchor: prop.position,
    forward: yawToForward(prop.rotationY),
    lookAt: prop.position,
  }
}

// ---------------------------------------------------------------------------
// Framing table
// ---------------------------------------------------------------------------

type FramingSpec = { distanceM: number; heightM: number; fovDeg: number }

/**
 * Distance from subject / absolute camera height / vertical FOV per
 * `framing`, tuned for a 9:16 **vertical** frame (fovDeg here is vertical
 * FOV, §2). A portrait frame reads "close" at a noticeably wider vertical
 * FOV than a 16:9 frame would for an equivalent shot size, since the crop
 * is already tight left-to-right — these numbers are chosen for that
 * frame, not lifted from landscape cinematography defaults.
 *
 * | framing         | distance (m) | height (m) | fovDeg |
 * |-----------------|-------------:|-----------:|-------:|
 * | `wide`          | 6.0          | 1.7        | 60     |
 * | `medium`        | 3.0          | 1.6        | 45     |
 * | `close`         | 1.2          | 1.5        | 32     |
 * | `over_shoulder` | 1.0          | 1.6        | 38     |
 * | `low`           | 2.5          | 0.6        | 50     |
 * | `high`          | 2.5          | 3.0        | 50     |
 *
 * `low`/`high` keep `medium`'s distance and instead move the camera height
 * well below/above eye level, tilting the look direction accordingly (the
 * `lookAt` stays pinned to the subject).
 */
const FRAMING_TABLE: Record<Camera["framing"], FramingSpec> = {
  wide: { distanceM: 6.0, heightM: 1.7, fovDeg: 60 },
  medium: { distanceM: 3.0, heightM: 1.6, fovDeg: 45 },
  close: { distanceM: 1.2, heightM: 1.5, fovDeg: 32 },
  over_shoulder: { distanceM: 1.0, heightM: 1.6, fovDeg: 38 },
  low: { distanceM: 2.5, heightM: 0.6, fovDeg: 50 },
  high: { distanceM: 2.5, heightM: 3.0, fovDeg: 50 },
}

function computeStartPose(
  framing: Camera["framing"],
  frame: SubjectFrame
): CameraPose {
  const spec = FRAMING_TABLE[framing]

  if (framing === "over_shoulder") {
    // Behind-and-to-the-side of the subject, at their own eye height,
    // looking past their shoulder in the direction they face.
    const behind = scale(frame.forward, -spec.distanceM * 0.6)
    const right = rotateAroundY(frame.forward, 90)
    const lateral = scale(right, spec.distanceM * 0.6)
    const position: Vec3 = [
      frame.anchor[0] + behind[0] + lateral[0],
      spec.heightM,
      frame.anchor[2] + behind[2] + lateral[2],
    ]
    return { position, lookAt: frame.lookAt, fovDeg: spec.fovDeg }
  }

  const offset = scale(frame.forward, spec.distanceM)
  const position: Vec3 = [
    frame.anchor[0] + offset[0],
    spec.heightM,
    frame.anchor[2] + offset[2],
  ]
  return { position, lookAt: frame.lookAt, fovDeg: spec.fovDeg }
}

// ---------------------------------------------------------------------------
// Move -> end pose
// ---------------------------------------------------------------------------

const DOLLY_IN_FACTOR = 0.5
const DOLLY_OUT_FACTOR = 1.7
const MIN_CAMERA_DISTANCE_M = 0.5
const PAN_ANGLE_DEG = 30
const ORBIT_ANGLE_DEG = 45
/** A small, fixed yaw drift — "handheld" is a subtle move, not a big one. Deterministic (no PRNG), per D-04. */
const HANDHELD_DRIFT_DEG = 4

/**
 * Portrait 9:16 frame (§1) — vertical `fovDeg` implies a much narrower
 * *horizontal* FOV than the same number would in landscape. `pan`/
 * `handheld` rotate the look direction in the horizontal plane, so they
 * need this to know how much horizontal swing the frame can actually hold
 * before the subject falls outside it.
 */
const ASPECT_WIDTH_OVER_HEIGHT = 9 / 16

function degToRad(deg: number): number {
  return (deg * Math.PI) / 180
}

function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI
}

function horizontalHalfFovDeg(verticalFovDeg: number): number {
  const verticalHalfRad = degToRad(verticalFovDeg / 2)
  const horizontalHalfRad = Math.atan(Math.tan(verticalHalfRad) * ASPECT_WIDTH_OVER_HEIGHT)
  return radToDeg(horizontalHalfRad)
}

/**
 * `pan`/`handheld` rotate the look direction *away* from wherever it
 * started, by design — but §2's regression guard requires the subject to
 * stay inside the frustum at every pose time, including `end`. A fixed
 * `PAN_ANGLE_DEG`/`HANDHELD_DRIFT_DEG` can exceed a narrow framing's
 * horizontal half-FOV (portrait aspect makes this easy — see
 * `ASPECT_WIDTH_OVER_HEIGHT`), so both are capped to a safe fraction of the
 * frame's actual horizontal half-FOV instead of applied verbatim. This
 * keeps every framing's pan/handheld a *visible* sweep/drift while
 * guaranteeing the subject never leaves frame purely from the angle math.
 */
const SWEEP_SAFETY_RATIO = 0.6

function safeSweepAngleDeg(requestedDeg: number, fovDeg: number): number {
  return Math.min(requestedDeg, horizontalHalfFovDeg(fovDeg) * SWEEP_SAFETY_RATIO)
}

/**
 * Resolves the `end` numeric pose for a non-`static` move. Anchored on
 * `endFrame` — the subject's resolved frame *at shot end* (§2's table) —
 * rather than transformed from `start`, so a subject that moved during the
 * shot (e.g. mid-shot `walk`) is still framed correctly at the end: `start`
 * and `end` are each an independent, subject-correct pose for their own
 * instant, not a start pose mechanically dragged forward.
 */
function computeEndPose(
  move: Exclude<Camera["move"], "static">,
  framing: Camera["framing"],
  endFrame: SubjectFrame
): CameraPose {
  const endAnchor = computeStartPose(framing, endFrame)

  switch (move) {
    case "dolly_in":
    case "dolly_out": {
      const toCamera = subtract(endAnchor.position, endAnchor.lookAt)
      const currentDistance = length(toCamera)
      const factor = move === "dolly_in" ? DOLLY_IN_FACTOR : DOLLY_OUT_FACTOR
      const targetDistance = Math.max(
        currentDistance * factor,
        MIN_CAMERA_DISTANCE_M
      )
      const direction: Vec3 =
        currentDistance > 0 ? scale(toCamera, 1 / currentDistance) : [0, 0, 1]
      const position = add(endAnchor.lookAt, scale(direction, targetDistance))
      return { position, lookAt: endAnchor.lookAt, fovDeg: endAnchor.fovDeg }
    }

    case "pan": {
      const panAngleDeg = safeSweepAngleDeg(PAN_ANGLE_DEG, endAnchor.fovDeg)
      const toLookAt = subtract(endAnchor.lookAt, endAnchor.position)
      const rotated = rotateAroundY(toLookAt, panAngleDeg)
      return {
        position: endAnchor.position,
        lookAt: add(endAnchor.position, rotated),
        fovDeg: endAnchor.fovDeg,
      }
    }

    case "orbit": {
      const toCamera = subtract(endAnchor.position, endAnchor.lookAt)
      const rotated = rotateAroundY(toCamera, ORBIT_ANGLE_DEG)
      return {
        position: add(endAnchor.lookAt, rotated),
        lookAt: endAnchor.lookAt,
        fovDeg: endAnchor.fovDeg,
      }
    }

    case "handheld": {
      const driftDeg = safeSweepAngleDeg(HANDHELD_DRIFT_DEG, endAnchor.fovDeg)
      const toLookAt = subtract(endAnchor.lookAt, endAnchor.position)
      const rotated = rotateAroundY(toLookAt, driftDeg)
      return {
        position: endAnchor.position,
        lookAt: add(endAnchor.position, rotated),
        fovDeg: endAnchor.fovDeg,
      }
    }
  }
}

// ---------------------------------------------------------------------------
// public API
// ---------------------------------------------------------------------------

export function resolveCamera(
  intent: CameraIntent,
  graph: SceneGraph,
  timing: ShotTiming
): { start: CameraPose; end?: CameraPose } {
  const midSec = timing.startSec + timing.durationSec / 2
  const endSec = timing.startSec + timing.durationSec
  // §2's table: a static shot frames the subject at the shot's *midpoint*
  // (so a moving subject stays in frame the whole shot); any other move
  // frames them at the shot's start instead (the `end` pose, below, covers
  // where they are by the shot's end).
  const startAtSec = intent.move === "static" ? midSec : timing.startSec

  const startFrame = resolveSubjectFrame(intent.subject, graph, startAtSec)
  const start = computeStartPose(intent.framing, startFrame)

  if (intent.move === "static") {
    return { start }
  }

  const endFrame = resolveSubjectFrame(intent.subject, graph, endSec)
  const end = computeEndPose(intent.move, intent.framing, endFrame)
  return { start, end }
}
