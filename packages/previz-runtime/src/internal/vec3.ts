/**
 * Minimal, pure Vec3 helpers (right-handed, Y-up, meters — same convention
 * as `@previz/scene-graph`'s `src/internal/vec3.ts`, §1 of
 * `docs/architecture/01-scene-graph.md`).
 *
 * Duplicated rather than imported: `@previz/scene-graph/src/internal/*` is
 * not part of that package's public `exports` map, so this runtime keeps
 * its own copy of the same handful of functions instead of reaching past
 * the contract boundary.
 */

import type { Vec3 } from "@previz/scene-graph"

export function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

export function subtract(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

export function scale(v: Vec3, s: number): Vec3 {
  return [v[0] * s, v[1] * s, v[2] * s]
}

export function length(v: Vec3): number {
  return Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
}

export function distance(a: Vec3, b: Vec3): number {
  return length(subtract(b, a))
}

/** Rotates `v` by `deg` around the Y axis (yaw). X/Z only; Y passes through unchanged. */
export function rotateAroundY(v: Vec3, deg: number): Vec3 {
  const rad = (deg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return [v[0] * cos + v[2] * sin, v[1], -v[0] * sin + v[2] * cos]
}

/** `rotationY = 0` faces `+Z` (scene-graph §1). */
export function yawToForward(rotationYRad: number): Vec3 {
  return [Math.sin(rotationYRad), 0, Math.cos(rotationYRad)]
}

/** Inverse of `yawToForward`: the world-space yaw (radians) that makes `+Z` point along `direction`. */
export function worldYawTo(direction: Vec3): number {
  return Math.atan2(direction[0], direction[2])
}
