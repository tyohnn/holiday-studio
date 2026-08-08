/**
 * Frame observation — "does this shot actually show its subject?"
 *
 * `validate()` answers whether a graph is *structurally* legal; nothing
 * answered whether it is *visually* meaningful. That gap is what let the v0.1
 * camera defect through: `alley-encounter` shot 3 framed the actor's
 * scene-start position rather than where they had walked to, and the
 * resulting shot — 0 of 561,600 pixels non-background — passed 208 tests.
 *
 * The projection math below was written for that regression guard and lived
 * inside `tests/camera-frustum.test.ts`, where it could only ever protect the
 * fixtures. It is promoted here so the same check is available to the agent
 * at runtime (`check_framing`) and to any caller that wants to know whether
 * an edit emptied the frame.
 *
 * Pure projection only — no three.js, no WebGL, no clock (D-04). `NEAR`/`FAR`
 * and the aspect ratio match `previz-runtime`'s `PrevizCanvas.tsx` R3F camera,
 * so what this reports and what the user sees agree.
 */

import { resolveRefPosition } from "./root-timeline"
import type { CameraPose, Ref, SceneGraph, Vec3 } from "./schema"

/** Matches `previz-runtime`'s `PrevizCanvas.tsx` R3F camera. */
export const FRUSTUM_NEAR = 0.1
export const FRUSTUM_FAR = 200
/** 9:16 portrait frame (§1). */
export const ASPECT_WIDTH_OVER_HEIGHT = 9 / 16

// ---------------------------------------------------------------------------
// vec helpers (local, so this module stays dependency-free)
// ---------------------------------------------------------------------------

function vsub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
function vdot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
function vcross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ]
}
function vlen(a: Vec3): number {
  return Math.sqrt(vdot(a, a))
}
function vnorm(a: Vec3): Vec3 {
  const l = vlen(a)
  return l > 0 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 0]
}

// ---------------------------------------------------------------------------
// Projection
// ---------------------------------------------------------------------------

export type FramePoint = {
  /** Distance along the view axis, in meters. Negative means behind the camera. */
  depthM: number
  /** Horizontal position in frame: 0 centered, ±1 at the left/right edge. */
  x: number
  /** Vertical position in frame: 0 centered, ±1 at the bottom/top edge. */
  y: number
  /** Half the frame's world-space height at this depth, in meters. */
  halfHeightM: number
}

/**
 * Projects a world point into normalized frame coordinates for `pose`.
 * Returns `x`/`y` in frame-edge units, so callers can reason about "how far
 * off-center" without re-deriving a camera basis.
 */
export function projectToFrame(pose: CameraPose, point: Vec3): FramePoint {
  const forward = vnorm(vsub(pose.lookAt, pose.position))
  // Degenerate-up guard: if `forward` is (near-)parallel to world-up, fall
  // back to a different reference so `cross` doesn't collapse to zero.
  const worldUp: Vec3 = Math.abs(forward[1]) > 0.999 ? [0, 0, 1] : [0, 1, 0]
  const right = vnorm(vcross(forward, worldUp))
  const up = vcross(right, forward)

  const rel = vsub(point, pose.position)
  const depthM = vdot(rel, forward)

  const halfFovYRad = (pose.fovDeg / 2) * (Math.PI / 180)
  const halfHeightM = Math.abs(depthM) * Math.tan(halfFovYRad)
  const halfWidthM = halfHeightM * ASPECT_WIDTH_OVER_HEIGHT

  return {
    depthM,
    x: halfWidthM > 0 ? vdot(rel, right) / halfWidthM : 0,
    y: halfHeightM > 0 ? vdot(rel, up) / halfHeightM : 0,
    halfHeightM,
  }
}

export type FrustumCheck = { inside: boolean; reason: string }

/** Standard symmetric-frustum containment for a single world point. */
export function isInsideFrustum(pose: CameraPose, point: Vec3): FrustumCheck {
  const p = projectToFrame(pose, point)

  if (p.depthM <= FRUSTUM_NEAR || p.depthM >= FRUSTUM_FAR) {
    return {
      inside: false,
      reason: `depth ${p.depthM.toFixed(2)}m outside (${FRUSTUM_NEAR}, ${FRUSTUM_FAR})`,
    }
  }
  if (Math.abs(p.y) > 1) {
    return {
      inside: false,
      reason: `vertical offset ${(p.y * p.halfHeightM).toFixed(2)}m exceeds half-height ${p.halfHeightM.toFixed(2)}m`,
    }
  }
  if (Math.abs(p.x) > 1) {
    const halfWidthM = p.halfHeightM * ASPECT_WIDTH_OVER_HEIGHT
    return {
      inside: false,
      reason: `horizontal offset ${(p.x * halfWidthM).toFixed(2)}m exceeds half-width ${halfWidthM.toFixed(2)}m`,
    }
  }
  return { inside: true, reason: "ok" }
}

// ---------------------------------------------------------------------------
// Per-shot framing report
// ---------------------------------------------------------------------------

/** World-space height of a subject, used to estimate how much frame it fills. */
function subjectHeightM(ref: Ref, graph: SceneGraph): number {
  if (ref.kind === "actor") {
    return graph.actors.find((a) => a.id === ref.ref)?.heightM ?? 0
  }
  if (ref.kind === "prop") {
    const prop = graph.props.find((p) => p.id === ref.ref)
    return prop ? prop.size[1] : 0
  }
  return 0
}

/**
 * How much of the frame the subject fills, bucketed so the model can act on
 * it without inventing its own thresholds. Derived from
 * `subjectHeightFraction` — the subject's height over the frame's height:
 *
 * | bucket     | fraction   | what the user sees                       |
 * |------------|-----------:|------------------------------------------|
 * | `cropped`  | > 1.0      | head/feet cut off by the frame edge      |
 * | `tight`    | 0.7 – 1.0  | close-up; fills most of the frame        |
 * | `balanced` | 0.35 – 0.7 | comfortably framed                       |
 * | `small`    | 0.15– 0.35 | wide; subject is small but legible       |
 * | `tiny`     | < 0.15     | subject is a speck — the shot reads empty|
 *
 * Measured reference (`single-actor-monologue`, 1.72m actor, `medium`): the
 * derived pose sits at 0.69 (`balanced`); `nudge_camera in 2m` takes it to
 * 2.08 (`cropped`); `out 6m` to 0.23 (`small`).
 */
export type SubjectFit = "cropped" | "tight" | "balanced" | "small" | "tiny"

export function classifyFit(subjectHeightFraction: number): SubjectFit {
  if (subjectHeightFraction > 1) return "cropped"
  if (subjectHeightFraction >= 0.7) return "tight"
  if (subjectHeightFraction >= 0.35) return "balanced"
  if (subjectHeightFraction >= 0.15) return "small"
  return "tiny"
}

export type PoseFraming = {
  /** The instant this pose frames, in absolute seconds (§2's table). */
  atSec: number
  /**
   * Whether the subject's aim point is inside the frustum. Note this is
   * *structurally* true for any pose `resolveCamera` produced, because
   * `lookAt` is the subject — which is exactly why it is a meaningful
   * **regression guard** (the v0.1 defect made `lookAt` disagree with where
   * the subject actually was at this instant) rather than a detector of
   * ordinary user error. For "did my edit make this shot unreadable?", read
   * `fit`.
   */
  inside: boolean
  reason: string
  distanceM: number
  /** Horizontal position in frame: 0 centered, ±1 at the edge. */
  offsetX: number
  /** Vertical position in frame: 0 centered, ±1 at the edge. */
  offsetY: number
  /**
   * The subject's height as a fraction of the frame's height. ~0 means the
   * subject is a speck (or absent); >1 means it overflows the frame.
   */
  subjectHeightFraction: number
  /** `subjectHeightFraction`, bucketed — the actionable signal for the agent. */
  fit: SubjectFit
  /** Every actor whose own aim point is inside this frame, subject included. */
  visibleActorIds: string[]
}

export type ShotFramingReport = {
  shotId: string
  /** False when `shotId` matches no shot — reported, never thrown. */
  found: boolean
  /** True only when every applicable pose keeps the subject in frame. */
  framed: boolean
  /** One line, in the user's language, safe to hand straight to the model. */
  summary: string
  start: PoseFraming
  /** Present only for non-`static` moves (§2: `end` exists exactly then). */
  end?: PoseFraming
}

const MISSING_POSE: PoseFraming = {
  atSec: 0,
  inside: false,
  reason: "shot not found",
  distanceM: 0,
  offsetX: 0,
  offsetY: 0,
  subjectHeightFraction: 0,
  fit: "tiny",
  visibleActorIds: [],
}

function describePose(
  pose: CameraPose,
  graph: SceneGraph,
  subject: Ref,
  atSec: number
): PoseFraming {
  // `resolveRefPosition` already lifts an actor to eye/chest height — the
  // same lift `resolveCamera` applies when it builds `lookAt` — so this is
  // the aim point as-is. Lifting again here would double it and report a
  // correctly-framed actor as ~`heightM * 0.9` above frame center.
  const aimPoint = resolveRefPosition(subject, atSec, graph)
  const height = subjectHeightM(subject, graph)

  const check = isInsideFrustum(pose, aimPoint)
  const projected = projectToFrame(pose, aimPoint)
  const subjectHeightFraction =
    projected.halfHeightM > 0 ? height / (projected.halfHeightM * 2) : 0

  // Who else is in this frame — the signal behind "두 사람이 한 화면에
  // 잡히나". Each actor is tested at their own position at `atSec`, so an
  // actor who walks into (or out of) frame during the scene is counted where
  // they actually are at this instant.
  const visibleActorIds = graph.actors
    .filter(
      (actor) =>
        isInsideFrustum(
          pose,
          resolveRefPosition({ kind: "actor", ref: actor.id }, atSec, graph)
        ).inside
    )
    .map((actor) => actor.id)

  return {
    atSec,
    inside: check.inside,
    reason: check.reason,
    distanceM: projected.depthM,
    offsetX: projected.x,
    offsetY: projected.y,
    subjectHeightFraction,
    fit: classifyFit(subjectHeightFraction),
    visibleActorIds,
  }
}

const FIT_LABEL: Record<SubjectFit, string> = {
  cropped: "화면을 넘쳐 머리·발이 잘립니다",
  tight: "화면을 거의 가득 채웁니다",
  balanced: "적절한 크기로 잡힙니다",
  small: "작게 잡힙니다",
  tiny: "거의 보이지 않을 만큼 작습니다",
}

function summarize(
  shotId: string,
  start: PoseFraming,
  end: PoseFraming | undefined
): string {
  const outOfFrame = !start.inside ? start : end && !end.inside ? end : undefined
  if (outOfFrame) {
    return `샷 "${shotId}"의 t=${outOfFrame.atSec.toFixed(2)}s에서 피사체가 프레임을 벗어납니다 (${outOfFrame.reason}).`
  }
  const pct = Math.round(start.subjectHeightFraction * 100)
  const others = start.visibleActorIds.length
  return (
    `샷 "${shotId}": 피사체가 화면 높이의 약 ${pct}%로 ${FIT_LABEL[start.fit]}` +
    ` (거리 ${start.distanceM.toFixed(2)}m, 화면 안 배우 ${others}명).`
  )
}

/**
 * Reports whether `shotId`'s camera actually frames its subject, at the
 * instant(s) §2's table says each pose applies:
 *   - `move === "static"` -> `start` reads the shot's midpoint
 *   - any other move      -> `start` reads the shot's start, `end` its end
 */
export function describeShotFraming(
  graph: SceneGraph,
  shotId: string
): ShotFramingReport {
  const shot = graph.shots.find((s) => s.id === shotId)
  if (!shot) {
    return {
      shotId,
      found: false,
      framed: false,
      summary: `샷 "${shotId}"을(를) 찾을 수 없습니다.`,
      start: MISSING_POSE,
    }
  }

  const midSec = shot.startSec + shot.durationSec / 2
  const endSec = shot.startSec + shot.durationSec
  const isStatic = shot.camera.move === "static"

  const start = describePose(
    shot.camera.start,
    graph,
    shot.camera.subject,
    isStatic ? midSec : shot.startSec
  )
  const end =
    !isStatic && shot.camera.end
      ? describePose(shot.camera.end, graph, shot.camera.subject, endSec)
      : undefined

  return {
    shotId,
    found: true,
    framed: start.inside && (end?.inside ?? true),
    summary: summarize(shotId, start, end),
    start,
    ...(end ? { end } : {}),
  }
}

export type GraphFramingReport = {
  /** True only when every shot frames its subject. */
  framed: boolean
  summary: string
  shots: ShotFramingReport[]
}

/** `describeShotFraming` across every shot — what `check_framing` returns with no `shotId`. */
export function describeGraphFraming(graph: SceneGraph): GraphFramingReport {
  const shots = graph.shots.map((shot) => describeShotFraming(graph, shot.id))
  const broken = shots.filter((s) => !s.framed)
  return {
    framed: broken.length === 0,
    summary:
      broken.length === 0
        ? `샷 ${shots.length}개 모두 피사체를 프레임 안에 담고 있습니다.`
        : `샷 ${broken.length}/${shots.length}개에서 피사체가 프레임을 벗어납니다: ${broken
            .map((s) => s.shotId)
            .join(", ")}.`,
    shots,
  }
}
