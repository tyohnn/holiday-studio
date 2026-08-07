"use client"

/**
 * The Studio screen's playback clock — the "재생 시계" from
 * `docs/architecture/03-runtime.md` §1 ("requestAnimationFrame, 벽시계
 * 기반"), anchored to an absolute wall-clock timestamp and *recomputed*
 * fresh every frame (never accumulated from a per-frame delta), so a
 * dropped frame or a GC pause never drifts `t` — the same anti-drift
 * technique `@previz/previz-runtime/react`'s `usePlaybackClock` uses.
 *
 * This is a separate implementation rather than a direct use of that hook
 * because `usePlaybackClock` calls R3F's `useFrame`, which only works
 * inside a `<Canvas>` render tree — and `PrevizCanvas` (this milestone's
 * mandated preview component) owns its own internal `<Canvas>` without a
 * children slot to mount a driver component into. Studio's Shot Timeline
 * (F-PS-004) needs `t`/play/pause/seek *outside* the canvas too (for the
 * scrub slider, transport buttons, and time readouts), so this hook drives
 * `t` with a plain `requestAnimationFrame` loop at the DOM level instead,
 * and passes the result into `<PrevizCanvas t={...} />` as a controlled
 * prop — exactly the contract `PrevizCanvas`'s own header describes ("t is
 * a prop, driven externally... never derived internally from useFrame's
 * delta").
 */

import { useCallback, useEffect, useRef, useState } from "react"
import { resolvePlayStartTime } from "@/lib/studio/timeline"

export type StudioClock = {
  /** Current playback time in seconds, `[0, durationSec]`. */
  t: number
  playing: boolean
  play: () => void
  pause: () => void
  seek: (nextT: number) => void
  restart: () => void
}

const now = (): number => performance.now() / 1000

export function useStudioClock(durationSec: number): StudioClock {
  const [playing, setPlaying] = useState(false)
  const [t, setT] = useState(0)

  // `anchor` = the wall-clock time corresponding to t=0 for the current
  // play session; `tRef` mirrors the last computed `t` for pause/seek math
  // without waiting on a re-render.
  const anchorRef = useRef(now())
  const tRef = useRef(0)

  const seek = useCallback(
    (nextT: number) => {
      const clamped = Math.min(Math.max(nextT, 0), durationSec)
      tRef.current = clamped
      anchorRef.current = now() - clamped
      setT(clamped)
    },
    [durationSec]
  )

  const play = useCallback(() => {
    const startT = resolvePlayStartTime(tRef.current, durationSec)
    tRef.current = startT
    anchorRef.current = now() - startT
    setT(startT)
    setPlaying(true)
  }, [durationSec])

  const pause = useCallback(() => setPlaying(false), [])
  const restart = useCallback(() => seek(0), [seek])

  // If `durationSec` changes under a project edit, keep `t` in range.
  useEffect(() => {
    if (tRef.current > durationSec) {
      seek(durationSec)
    }
  }, [durationSec, seek])

  useEffect(() => {
    if (!playing) return

    let frameId: number

    const tick = () => {
      const elapsed = now() - anchorRef.current
      if (elapsed >= durationSec) {
        tRef.current = durationSec
        setT(durationSec)
        setPlaying(false)
        return
      }
      tRef.current = elapsed
      setT(elapsed)
      frameId = requestAnimationFrame(tick)
    }

    frameId = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frameId)
  }, [playing, durationSec])

  return { t, playing, play, pause, seek, restart }
}
