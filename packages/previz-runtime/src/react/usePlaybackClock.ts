/**
 * The "재생 시계" from §1: "requestAnimationFrame, 벽시계 기반." §1 also
 * forbids building state out of `useFrame`'s `delta` ("useFrame의 delta
 *누적으로 상태를 만들지 않는다") — summing per-frame deltas drifts and
 * isn't reproducible. Instead this anchors `t` to an absolute wall-clock
 * timestamp and *recomputes* `t = now() - anchor` fresh every frame, so a
 * dropped frame or a long GC pause never accumulates error.
 *
 * This hook only produces `t` (plus play/pause/seek controls) — the actual
 * "apply `evaluate(graph, t)` to three.js objects" step lives in
 * `PrevizCanvas`/`ActorRig`, keeping this file free of any scene-graph or
 * `evaluate` knowledge.
 */

import { useCallback, useEffect, useRef, useState } from "react"
import { useFrame } from "@react-three/fiber"

export type PlaybackClock = {
  /** Current playback time in seconds, `[0, durationSec]`. */
  t: number
  playing: boolean
  play: () => void
  pause: () => void
  seek: (nextT: number) => void
  restart: () => void
}

export type UsePlaybackClockOptions = {
  durationSec: number
  autoPlay?: boolean
  /**
   * Injected wall clock, seconds. Defaults to `performance.now() / 1000`.
   * `evaluate`/the pure layer never call this — only this React hook does,
   * and only to anchor the *playback* clock (§1's "재생 시계"), which is
   * explicitly wall-clock based, as opposed to the *capture* clock
   * (`f / fps`) that `export.ts`'s `renderFrames` uses instead.
   */
  now?: () => number
}

const defaultNow = (): number => performance.now() / 1000

export function usePlaybackClock(options: UsePlaybackClockOptions): PlaybackClock {
  const { durationSec, autoPlay = false, now = defaultNow } = options

  const [playing, setPlaying] = useState(autoPlay)
  const [t, setT] = useState(0)

  // `anchor` = the wall-clock time that corresponds to t=0 for the current
  // play session; `tRef` mirrors the last computed `t` for pause/seek math.
  const anchorRef = useRef(now())
  const tRef = useRef(0)

  const seek = useCallback(
    (nextT: number) => {
      const clamped = Math.min(Math.max(nextT, 0), durationSec)
      tRef.current = clamped
      anchorRef.current = now() - clamped
      setT(clamped)
    },
    [durationSec, now]
  )

  const play = useCallback(() => {
    anchorRef.current = now() - tRef.current
    setPlaying(true)
  }, [now])

  const pause = useCallback(() => setPlaying(false), [])
  const restart = useCallback(() => seek(0), [seek])

  useEffect(() => {
    // If `durationSec` changes under a project edit, keep `t` in range.
    if (tRef.current > durationSec) {
      seek(durationSec)
    }
  }, [durationSec, seek])

  useFrame(() => {
    if (!playing) return
    const elapsed = now() - anchorRef.current
    if (elapsed >= durationSec) {
      tRef.current = durationSec
      setT(durationSec)
      setPlaying(false)
      return
    }
    tRef.current = elapsed
    setT(elapsed)
  })

  return { t, playing, play, pause, seek, restart }
}
