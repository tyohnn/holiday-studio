/**
 * Pure scalar/interpolation helpers shared by `evaluate.ts`, `camera.ts`
 * and `actions/*`. No `Math.random`, no clocks — every function here is a
 * deterministic function of its arguments (see `docs/architecture/03-runtime.md` §1).
 */

import type { Vec3 } from "@previz/scene-graph"

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

export function clamp01(value: number): number {
  return clamp(value, 0, 1)
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]
}

/** Wraps an angle (radians) into `(-PI, PI]`. */
export function normalizeAngle(angleRad: number): number {
  let a = angleRad % (2 * Math.PI)
  if (a > Math.PI) a -= 2 * Math.PI
  if (a <= -Math.PI) a += 2 * Math.PI
  return a
}

/** Shortest-path interpolation between two angles (radians). */
export function lerpAngle(a: number, b: number, t: number): number {
  const diff = normalizeAngle(b - a)
  return a + diff * t
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180
}

/** `easeInOutQuad` — the only non-`linear` easing in `CameraEasingSchema`/action envelopes. */
export function easeInOutQuad(t: number): number {
  const c = clamp01(t)
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2
}

export type EasingKind = "linear" | "ease_in_out"

export function applyEasing(kind: EasingKind, t: number): number {
  return kind === "linear" ? clamp01(t) : easeInOutQuad(t)
}
