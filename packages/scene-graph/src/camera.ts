/**
 * `resolveCamera` — the pure function from §2 ("왜 framing/move와
 * CameraPose를 둘 다 저장하나") that turns camera *intent* (`framing`,
 * `move`, `subject`) into numeric `CameraPose`s. Deterministic: same
 * input always produces the same output, no randomness, no reference to
 * anything outside `(intent, graph)`.
 *
 * Frame: right-handed, Y-up, meters, degrees for angles (§1). Actors/props
 * face `+Z` at `rotationY = 0`.
 */

import type { Camera, CameraPose, Ref, SceneGraph, Vec3 } from "./schema.js"
import {
  add,
  length,
  rotateAroundY,
  scale,
  subtract,
  yawToForward,
} from "./internal/vec3.js"

export type CameraIntent = {
  framing: Camera["framing"]
  move: Camera["move"]
  subject: Ref
}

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

/** Approximate eye/chest height as a fraction of standing height, above `start.position` (assumed ground level). */
const ACTOR_LOOK_HEIGHT_RATIO = 0.9

function resolveSubjectFrame(ref: Ref, graph: SceneGraph): SubjectFrame {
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
    const anchor = actor.start.position
    const lookAt: Vec3 = [
      anchor[0],
      anchor[1] + actor.heightM * ACTOR_LOOK_HEIGHT_RATIO,
      anchor[2],
    ]
    return { anchor, forward: yawToForward(actor.start.rotationY), lookAt }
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

function computeEndPose(
  move: Camera["move"],
  start: CameraPose
): CameraPose | undefined {
  switch (move) {
    case "static":
      return undefined

    case "dolly_in":
    case "dolly_out": {
      const toCamera = subtract(start.position, start.lookAt)
      const currentDistance = length(toCamera)
      const factor = move === "dolly_in" ? DOLLY_IN_FACTOR : DOLLY_OUT_FACTOR
      const targetDistance = Math.max(
        currentDistance * factor,
        MIN_CAMERA_DISTANCE_M
      )
      const direction: Vec3 =
        currentDistance > 0 ? scale(toCamera, 1 / currentDistance) : [0, 0, 1]
      const position = add(start.lookAt, scale(direction, targetDistance))
      return { position, lookAt: start.lookAt, fovDeg: start.fovDeg }
    }

    case "pan": {
      const toLookAt = subtract(start.lookAt, start.position)
      const rotated = rotateAroundY(toLookAt, PAN_ANGLE_DEG)
      return {
        position: start.position,
        lookAt: add(start.position, rotated),
        fovDeg: start.fovDeg,
      }
    }

    case "orbit": {
      const toCamera = subtract(start.position, start.lookAt)
      const rotated = rotateAroundY(toCamera, ORBIT_ANGLE_DEG)
      return {
        position: add(start.lookAt, rotated),
        lookAt: start.lookAt,
        fovDeg: start.fovDeg,
      }
    }

    case "handheld": {
      const toLookAt = subtract(start.lookAt, start.position)
      const rotated = rotateAroundY(toLookAt, HANDHELD_DRIFT_DEG)
      return {
        position: start.position,
        lookAt: add(start.position, rotated),
        fovDeg: start.fovDeg,
      }
    }
  }
}

// ---------------------------------------------------------------------------
// public API
// ---------------------------------------------------------------------------

export function resolveCamera(
  intent: CameraIntent,
  graph: SceneGraph
): { start: CameraPose; end?: CameraPose } {
  const frame = resolveSubjectFrame(intent.subject, graph)
  const start = computeStartPose(intent.framing, frame)
  const end = computeEndPose(intent.move, start)
  return end ? { start, end } : { start }
}
