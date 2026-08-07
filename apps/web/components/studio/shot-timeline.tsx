"use client"

/**
 * Shot Timeline (PG-PS-002 tab 23 / F-PS-004 / US-PS-003). Up to 3 shots
 * with their durations, a scrub cursor synchronized with the canvas,
 * current shot / current time / total time readouts, and
 * play / pause / restart / scrub — all keyboard-operable with visible
 * focus (an explicit F-PS-004 acceptance criterion).
 *
 * All the shot-boundary/cursor math this renders comes from the pure
 * `@/lib/studio/timeline` module (unit-tested in `tests/timeline.test.ts`)
 * — this component only lays it out and wires events.
 */

import {
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconPlayerSkipBackFilled,
} from "@tabler/icons-react"
import type { Shot } from "@previz/scene-graph"
import { Button } from "@workspace/ui/components/button"
import { Slider } from "@workspace/ui/components/slider"
import { cn } from "@workspace/ui/lib/utils"
import {
  formatTimecode,
  shotIndexAtTime,
  totalDurationFromShots,
} from "@/lib/studio/timeline"

export type ShotTimelineProps = {
  shots: readonly Shot[]
  t: number
  playing: boolean
  onPlay: () => void
  onPause: () => void
  onRestart: () => void
  /** Scrubbing pauses playback first (standard transport behavior) — see `StudioShell`. */
  onScrub: (nextT: number) => void
}

const FRAME_STEP_SEC = 0.1

export function ShotTimeline({
  shots,
  t,
  playing,
  onPlay,
  onPause,
  onRestart,
  onScrub,
}: ShotTimelineProps) {
  const totalDurationSec = totalDurationFromShots(shots)
  const currentShotIndex = shotIndexAtTime(shots, t)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          샷{" "}
          <span className="font-medium text-foreground" data-testid="current-shot">
            {currentShotIndex + 1}
          </span>{" "}
          / {shots.length}
        </span>
        <span className="font-mono text-foreground tabular-nums">
          {formatTimecode(t)} <span className="text-muted-foreground">/ {formatTimecode(totalDurationSec)}</span>
        </span>
      </div>

      {/* Shot segments — widths proportional to duration, current shot highlighted, each a quick-jump-to-start control. */}
      <div className="flex h-2 gap-1">
        {shots.map((shot, index) => (
          <button
            key={shot.id}
            type="button"
            onClick={() => onScrub(shot.startSec)}
            aria-label={`샷 ${index + 1}로 이동 (길이 ${formatTimecode(shot.durationSec)})`}
            aria-current={index === currentShotIndex ? "true" : undefined}
            style={{ flexGrow: shot.durationSec, flexBasis: 0 }}
            className={cn(
              "h-full min-w-2 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
              index === currentShotIndex
                ? "bg-primary"
                : "bg-muted hover:bg-muted-foreground/40"
            )}
          />
        ))}
      </div>

      <Slider
        aria-label="재생 위치"
        min={0}
        max={totalDurationSec}
        step={FRAME_STEP_SEC}
        value={[t]}
        onValueChange={(value) => onScrub(Array.isArray(value) ? (value[0] ?? 0) : value)}
      />

      <div className="flex items-center justify-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          onClick={onRestart}
          aria-label="처음부터 다시 재생"
        >
          <IconPlayerSkipBackFilled />
        </Button>
        {playing ? (
          <Button type="button" size="icon" onClick={onPause} aria-label="일시정지">
            <IconPlayerPauseFilled />
          </Button>
        ) : (
          <Button type="button" size="icon" onClick={onPlay} aria-label="재생">
            <IconPlayerPlayFilled />
          </Button>
        )}
      </div>
    </div>
  )
}
