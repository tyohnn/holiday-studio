/**
 * §4 camera interpolation. Consumes only `shot.camera.start`/`end`
 * numerics — `framing`/`move` were already turned into those numbers by
 * `@previz/scene-graph`'s `resolveCamera`, and re-deriving them here would
 * create the "two truths" the doc explicitly warns against.
 */

import type { CameraPose, Shot, Vec3 } from "@previz/scene-graph"
import { applyEasing, clamp01, lerp, lerpAngle, lerpVec3 } from "./internal/math.js"
import { hashStringToSeed, mulberry32 } from "./internal/prng.js"
import { add, length, subtract } from "./internal/vec3.js"

export type CameraFrame = { position: Vec3; lookAt: Vec3; fovDeg: number }

/**
 * §4: "orbit은 위치를 subject 중심 호(arc)로 보간, 나머지는 선형."
 * `resolveCamera`'s `orbit` case only rotates the position around
 * `start.lookAt` (`end.lookAt === start.lookAt`), so that point is the
 * arc's center.
 */
function orbitInterpolate(start: CameraPose, end: CameraPose, eased: number): CameraFrame {
  const center = start.lookAt
  const startOffset = subtract(start.position, center)
  const endOffset = subtract(end.position, center)
  const startAngle = Math.atan2(startOffset[0], startOffset[2])
  const endAngle = Math.atan2(endOffset[0], endOffset[2])
  const angle = lerpAngle(startAngle, endAngle, eased)
  const startRadius = length([startOffset[0], 0, startOffset[2]])
  const endRadius = length([endOffset[0], 0, endOffset[2]])
  const radius = lerp(startRadius, endRadius, eased)
  const height = lerp(startOffset[1], endOffset[1], eased)
  const position: Vec3 = [
    center[0] + radius * Math.sin(angle),
    center[1] + height,
    center[2] + radius * Math.cos(angle),
  ]
  return {
    position,
    lookAt: lerpVec3(start.lookAt, end.lookAt, eased),
    fovDeg: lerp(start.fovDeg, end.fovDeg, eased),
  }
}

function computeBaseFrame(camera: Shot["camera"], shotLocalT: number, shotDurationSec: number): CameraFrame {
  if (camera.move === "static" || !camera.end) {
    return { position: camera.start.position, lookAt: camera.start.lookAt, fovDeg: camera.start.fovDeg }
  }
  const progress = shotDurationSec > 0 ? clamp01(shotLocalT / shotDurationSec) : 1
  const eased = applyEasing(camera.easing, progress)
  if (camera.move === "orbit") {
    return orbitInterpolate(camera.start, camera.end, eased)
  }
  return {
    position: lerpVec3(camera.start.position, camera.end.position, eased),
    lookAt: lerpVec3(camera.start.lookAt, camera.end.lookAt, eased),
    fovDeg: lerp(camera.start.fovDeg, camera.end.fovDeg, eased),
  }
}

const NOISE_LAYER_COUNT = 3
const NOISE_MIN_FREQUENCY_HZ = 0.15
const NOISE_FREQUENCY_RANGE_HZ = 0.35
const POSITION_NOISE_AMPLITUDE_M = 0.015
const LOOKAT_NOISE_AMPLITUDE_M = 0.04

type NoiseLayer = { freqHz: number; phase: number; weight: number }

/**
 * §4: "handheld는 graph.id 시드 PRNG 기반 저주파 노이즈. 시드가 고정이므로
 * 결정론 유지." The PRNG only runs *once*, here, to fix a handful of
 * sine-wave parameters; the returned function is then a plain deterministic
 * function of `t` (continuous low-frequency drift, not per-frame jitter).
 */
export function createHandheldNoise(graphId: string, shotId: string): (tSec: number) => { positionOffset: Vec3; lookAtOffset: Vec3 } {
  const rand = mulberry32(hashStringToSeed(`${graphId}:${shotId}:handheld`))
  const layers: NoiseLayer[] = Array.from({ length: NOISE_LAYER_COUNT }, () => ({
    freqHz: NOISE_MIN_FREQUENCY_HZ + rand() * NOISE_FREQUENCY_RANGE_HZ,
    phase: rand() * Math.PI * 2,
    weight: 0.3 + rand() * 0.7,
  }))
  const totalWeight = layers.reduce((sum, l) => sum + l.weight, 0)

  function sampleAxis(tSec: number, axisPhaseOffset: number): number {
    if (totalWeight <= 0) return 0
    let sum = 0
    for (const layer of layers) {
      sum += layer.weight * Math.sin(2 * Math.PI * layer.freqHz * tSec + layer.phase + axisPhaseOffset)
    }
    return sum / totalWeight
  }

  return (tSec: number) => ({
    positionOffset: [
      sampleAxis(tSec, 0) * POSITION_NOISE_AMPLITUDE_M,
      sampleAxis(tSec, 1.7) * POSITION_NOISE_AMPLITUDE_M * 0.5,
      sampleAxis(tSec, 3.4) * POSITION_NOISE_AMPLITUDE_M,
    ],
    lookAtOffset: [
      sampleAxis(tSec, 5.1) * LOOKAT_NOISE_AMPLITUDE_M,
      sampleAxis(tSec, 6.8) * LOOKAT_NOISE_AMPLITUDE_M * 0.5,
      sampleAxis(tSec, 8.5) * LOOKAT_NOISE_AMPLITUDE_M,
    ],
  })
}

export type EvaluateCameraOptions = { reducedMotion: boolean }

/**
 * Resolves a shot's camera at `shotLocalT` (seconds into the shot).
 * §4: "샷 전환은 하드 컷. 샷 사이 카메라 보간 없음." — satisfied simply
 * by only ever looking at the current shot's own `start`/`end`.
 */
export function evaluateCamera(
  shot: Shot,
  shotLocalT: number,
  graphId: string,
  options: EvaluateCameraOptions
): CameraFrame {
  const base = computeBaseFrame(shot.camera, shotLocalT, shot.durationSec)
  if (shot.camera.move !== "handheld" || options.reducedMotion) {
    // §4: "prefers-reduced-motion이면 노이즈 진폭을 0으로 만든다." Skipping
    // the noise call entirely (rather than multiplying by 0) guarantees an
    // exact zero, not just a floating-point near-zero.
    return base
  }
  const noise = createHandheldNoise(graphId, shot.id)
  const offset = noise(shotLocalT)
  return {
    position: add(base.position, offset.positionOffset),
    lookAt: add(base.lookAt, offset.lookAtOffset),
    fovDeg: base.fovDeg,
  }
}
