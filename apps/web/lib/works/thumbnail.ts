/**
 * F-PS-010 "썸네일" without a thumbnail column (D-06,
 * `docs/architecture/00-decisions.md`): "런타임이 결정론적이므로(D-04) My
 * Works는 최신 버전의 graph로 t = 0 프레임을 그 자리에서 렌더하면 된다."
 *
 * This calls the exact same pure `evaluate(graph, 0)` `PrevizCanvas` would
 * for its first frame (`@previz/previz-runtime`, no React/three.js/WebGL —
 * see that package's index.ts header), then projects each actor's root
 * position through the shot's own camera with a plain pinhole projection to
 * get 2D percentages a `<svg>` can plot directly. No `<Canvas>` is ever
 * mounted, so a project list can call this once per card without paying for
 * N WebGL contexts (task spec item 3: "do not mount N full playback
 * canvases; a static single-frame render is the intent").
 *
 * Deliberately not camera-perfect (no lens distortion, no rig/joint
 * silhouette — just a colored dot per actor at their t=0 root position) —
 * enough to make a project recognizable in a list, not a reproduction of
 * what `PrevizCanvas` renders.
 */

import { evaluate, type CameraFrame } from "@previz/previz-runtime"
import type { SceneGraph, Vec3 } from "@previz/scene-graph"

export type ThumbnailActor = {
  id: string
  label: string
  hex: string
  /** 0..1, left to right. */
  xPct: number
  /** 0..1, top to bottom. */
  yPct: number
  /** Relative on-screen size — closer to the camera draws larger. Already clamped to a sane range. */
  scale: number
}

export type SceneThumbnail = {
  backgroundHex: string
  groundHex: string
  actors: ThumbnailActor[]
}

/** Matches `Meta.aspect` (F-PS-003's fixed 9:16 canvas) — width/height. */
const THUMBNAIL_ASPECT = 9 / 16

const WORLD_UP: Vec3 = [0, 1, 0]
/** Points at or behind the camera (within 5cm) are dropped rather than divided-by-near-zero. */
const NEAR_EPSILON_M = 0.05

function subtract(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
function length(v: Vec3): number {
  return Math.hypot(v[0], v[1], v[2])
}
function normalize(v: Vec3): Vec3 {
  const len = length(v)
  return len > 1e-6 ? [v[0] / len, v[1] / len, v[2] / len] : [0, 0, 1]
}
function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ]
}
function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

type Projected = { xPct: number; yPct: number; depth: number }

/** Standard pinhole projection using the same `CameraFrame` fields (`position`/`lookAt`/`fovDeg`) `evaluateCamera` produces for `PrevizCanvas`. */
function projectPoint(camera: CameraFrame, point: Vec3): Projected | null {
  const forward = normalize(subtract(camera.lookAt, camera.position))
  let right = normalize(cross(forward, WORLD_UP))
  if (length(right) < 1e-6) right = [1, 0, 0] // camera looking straight up/down: WORLD_UP is parallel to forward.
  const up = cross(right, forward)

  const relative = subtract(point, camera.position)
  const depth = dot(relative, forward)
  if (depth <= NEAR_EPSILON_M) return null // behind (or right at) the camera

  const vx = dot(relative, right)
  const vy = dot(relative, up)

  const tanHalfFovY = Math.tan((camera.fovDeg * Math.PI) / 360)
  const tanHalfFovX = tanHalfFovY * THUMBNAIL_ASPECT

  const ndcX = vx / depth / tanHalfFovX
  const ndcY = vy / depth / tanHalfFovY

  return { xPct: (ndcX + 1) / 2, yPct: (1 - ndcY) / 2, depth }
}

const ENVIRONMENT_BACKGROUND: Record<
  SceneGraph["environment"]["preset"],
  string
> = {
  interior: "#2b2620",
  exterior: "#1b2733",
  abstract: "#1a1a1f",
}

const MIN_SCALE = 0.55
const MAX_SCALE = 1.35
const SCALE_REFERENCE_DEPTH_M = 4

export function projectSceneThumbnail(graph: SceneGraph): SceneThumbnail {
  const frame = evaluate(graph, 0)

  const actors: ThumbnailActor[] = []
  for (const actor of graph.actors) {
    const actorFrame = frame.actors[actor.id]
    if (!actorFrame) continue
    const projected = projectPoint(frame.camera, actorFrame.root.position)
    if (!projected) continue
    const scale = clamp(
      SCALE_REFERENCE_DEPTH_M / Math.max(projected.depth, 0.1),
      MIN_SCALE,
      MAX_SCALE
    )
    actors.push({
      id: actor.id,
      label: actor.label,
      hex: actor.colorTag.hex,
      xPct: clamp(projected.xPct, 0.06, 0.94),
      yPct: clamp(projected.yPct, 0.08, 0.92),
      scale,
    })
  }
  // Farther (smaller) actors drawn first, so a closer actor visually overlaps them — a cheap stand-in for real depth sorting.
  actors.sort((a, b) => a.scale - b.scale)

  return {
    backgroundHex: ENVIRONMENT_BACKGROUND[graph.environment.preset],
    groundHex: graph.environment.ground.color,
    actors,
  }
}
