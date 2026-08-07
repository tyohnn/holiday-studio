/**
 * Pure timeline math for the Shot Timeline (F-PS-004 / US-PS-003). No React,
 * no DOM — deliberately testable without WebGL, and the single source the
 * scrub UI, the playback clock, and the shot/time readouts all read from.
 *
 * Shot-boundary semantics are NOT reimplemented here. They are re-exported
 * from `@previz/previz-runtime`, which is the very code `evaluate()` uses, so
 * the timeline's idea of "current shot" cannot drift from what the canvas is
 * actually rendering (F-PS-004: "cursor, 현재 샷, 3D frame이 동기화된다").
 * A local re-derivation would keep passing its own tests right up until the
 * two definitions disagreed at a boundary — and that disagreement is exactly
 * the bug this criterion exists to catch.
 */

import {
  shotIndexAtTime,
  totalDurationFromShots,
  type ShotRange,
} from "@previz/previz-runtime"

export { shotIndexAtTime, totalDurationFromShots }
export type { ShotRange }

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/** F-PS-004 · cursor↔time mapping — scrub position (`0..1`) to seconds. */
export function cursorRatioToTime(ratio: number, totalDurationSec: number): number {
  if (totalDurationSec <= 0) return 0
  return clamp(ratio, 0, 1) * totalDurationSec
}

/** F-PS-004 · cursor↔time mapping — seconds to scrub position (`0..1`). */
export function timeToCursorRatio(t: number, totalDurationSec: number): number {
  if (totalDurationSec <= 0) return 0
  return clamp(t / totalDurationSec, 0, 1)
}

/**
 * F-PS-004 · replay-after-end. "끝에서 다시 재생할 수 있다" (US-PS-003):
 * pressing Play once playback has reached (or passed) the end restarts from
 * 0 instead of no-op'ing — otherwise there's no way to watch the previz
 * again without first dragging the scrub cursor back manually.
 */
export function resolvePlayStartTime(currentT: number, totalDurationSec: number): number {
  return currentT >= totalDurationSec ? 0 : currentT
}

/** `3.2` -> `"0:03.2"`. Used for the current-time / total-time readouts. */
export function formatTimecode(seconds: number): string {
  const clamped = Math.max(seconds, 0)
  const minutes = Math.floor(clamped / 60)
  const secs = clamped - minutes * 60
  return `${minutes}:${secs.toFixed(1).padStart(4, "0")}`
}
