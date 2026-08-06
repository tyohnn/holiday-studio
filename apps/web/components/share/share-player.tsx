"use client"

/**
 * Share Viewer's player (PG-PS-004 / F-PS-009). Read-only playback of the
 * share's pinned version — reuses Studio's Preview Canvas, Shot Timeline,
 * and Actor Legend (`@/components/studio/*`) so the render path and
 * timeline math are exactly the ones F-PS-003/F-PS-004 already cover, but
 * wires none of Studio's edit affordances: no `AgentChatPanel`, no
 * `restoreVersionAction`, no owner session id anywhere in this tree.
 *
 * Props are deliberately narrowed to `{ title, graph }` rather than the
 * full `Version` — a `Version` carries `origin` (which embeds the raw
 * revision prompt, see `agent-chat-panel.tsx`'s `originSummary`) and
 * `clampReports` (operator-facing reason codes), and F-PS-009's data rule
 * ("원본 private metadata와 편집 API 미노출") plus this task's explicit
 * instruction ("no prompt text or operator reason codes leaked") means
 * this component must be structurally unable to render either, not just
 * disciplined not to.
 */

import type { SceneGraph } from "@previz/scene-graph"

import { ActorLegend } from "@/components/studio/actor-legend"
import { PreviewCanvasPanel } from "@/components/studio/preview-canvas-panel"
import { ShotTimeline } from "@/components/studio/shot-timeline"
import { useReducedMotion } from "@/components/studio/use-reduced-motion"
import { useStudioClock } from "@/components/studio/use-studio-clock"

export type SharePlayerProps = {
  title: string
  graph: SceneGraph
}

export function SharePlayer({ title, graph }: SharePlayerProps) {
  const reducedMotion = useReducedMotion()
  const clock = useStudioClock(graph.meta.totalDurationSec)

  function handleScrub(nextT: number): void {
    clock.pause()
    clock.seek(nextT)
  }

  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col gap-4 p-4 sm:p-6">
      <section
        aria-label="Previz 재생"
        className="relative aspect-9/16 w-full shrink-0 overflow-hidden rounded-3xl"
      >
        <PreviewCanvasPanel graph={graph} t={clock.t} reducedMotion={reducedMotion} />

        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
          <div className="pointer-events-auto rounded-full bg-black/55 px-3 py-1.5 backdrop-blur-sm">
            <p className="text-xs font-medium text-white">{title}</p>
          </div>
          <div className="pointer-events-auto rounded-full bg-black/55 px-3 py-1.5 backdrop-blur-sm">
            <ActorLegend actors={graph.actors} />
          </div>
        </div>
      </section>

      <section
        aria-label="Shot Timeline"
        className="shrink-0 rounded-3xl bg-card p-4 ring-1 ring-foreground/5 dark:ring-foreground/10"
      >
        <ShotTimeline
          shots={graph.shots}
          t={clock.t}
          playing={clock.playing}
          onPlay={clock.play}
          onPause={clock.pause}
          onRestart={clock.restart}
          onScrub={handleScrub}
        />
      </section>
    </div>
  )
}
