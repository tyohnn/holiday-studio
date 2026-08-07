/**
 * Shared, pure Vec3 math (§1: right-handed, Y-up, meters). Used by both
 * `camera.ts` (camera pose resolution) and `patch.ts` (actor/camera
 * nudges), kept in one place so the rotation convention can't drift
 * between the two.
 */

import type { Vec3 } from "../schema"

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

export function normalize(v: Vec3): Vec3 {
  const len = length(v)
  return len > 0 ? scale(v, 1 / len) : [0, 0, 0]
}

export function lerpVec3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
}

/** Rotates `v` by `deg` around the Y axis (yaw). X/Z only; Y passes through unchanged. */
export function rotateAroundY(v: Vec3, deg: number): Vec3 {
  const rad = (deg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return [v[0] * cos + v[2] * sin, v[1], -v[0] * sin + v[2] * cos]
}

/** `rotationY = 0` faces `+Z` (§1). */
export function yawToForward(rotationYRad: number): Vec3 {
  return [Math.sin(rotationYRad), 0, Math.cos(rotationYRad)]
}

/** Inverse of `yawToForward`: the yaw (radians) that makes `+Z` point along `direction`. */
export function forwardToYaw(direction: Vec3): number {
  return Math.atan2(direction[0], direction[2])
}
