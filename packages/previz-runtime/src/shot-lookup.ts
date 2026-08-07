/**
 * Shot-boundary semantics — the single source of truth.
 *
 * `evaluate()` and the Studio timeline UI must agree on which shot a given
 * `t` belongs to; F-PS-004's acceptance criterion is literally "cursor, 현재
 * 샷, 3D frame이 동기화된다". Two independent implementations of this scan
 * would both keep passing their own tests while drifting apart at the edges
 * (half-open vs closed intervals, the final frame, out-of-range `t`), and the
 * disagreement would only ever show up as a UI that points at shot 2 while
 * the canvas renders shot 3. So it lives here once, and both sides import it.
 *
 * Takes the minimal shape rather than a full `Shot`, so the app can hand it
 * plain ranges without depending on the whole scene-graph type.
 */

export type ShotRange = {
  readonly startSec: number
  readonly durationSec: number
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

/** Total duration implied by the shot list — the last shot's end, given contiguity (I-6). */
export function totalDurationFromShots(shots: readonly ShotRange[]): number {
  const last = shots[shots.length - 1]
  return last ? last.startSec + last.durationSec : 0
}

/**
 * Index of the shot containing `t`.
 *
 * Each shot's interval is half-open (`[start, end)`) so contiguous shots never
 * both claim a boundary instant. The last shot is the exception: its end is
 * inclusive, so `t === totalDurationSec` still resolves to a real shot instead
 * of falling off the end (03-runtime.md §8, "마지막 프레임(t === duration)이
 * 범위를 벗어나지 않는다").
 *
 * `t` outside `[0, totalDuration]` is clamped in rather than rejected — a
 * scrub cursor and a playback clock can both overshoot by a fraction, and
 * neither should be able to produce an out-of-range shot index.
 */
export function shotIndexAtTime(shots: readonly ShotRange[], t: number): number {
  if (shots.length === 0) return 0

  const lastIndex = shots.length - 1
  const clampedT = clamp(t, 0, totalDurationFromShots(shots))

  for (let index = 0; index < shots.length; index++) {
    const shot = shots[index]
    if (shot === undefined) continue
    const end = shot.startSec + shot.durationSec
    if (clampedT < end || (index === lastIndex && clampedT <= end)) {
      return index
    }
  }

  return lastIndex
}

/** Position of `t` within its shot, clamped to `[0, durationSec]`. */
export function shotLocalTime(shot: ShotRange, t: number): number {
  return clamp(t - shot.startSec, 0, shot.durationSec)
}
