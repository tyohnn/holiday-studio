"use client"

/**
 * Studio (PG-PS-002) — the 3-pane workspace: Preview Canvas, Agent Chat,
 * and Shot Timeline, kept in sync through a single playback clock owned
 * here (`useStudioClock`) and passed down as plain props.
 *
 * Layout decision (IA-PS-020's "모바일에서 Studio를 읽기 전용으로 둘지" /
 * PG-PS-002's "데스크톱 3분할 vs 모바일 탭 스택" are both explicitly open
 * in `docs/specs/ia-screens.md` — this is the call made for this
 * milestone):
 *
 * - Desktop (`lg:` and up, 1024px+): a real 3-pane grid — Preview Canvas
 *   top-left, Shot Timeline bottom-left (full width of that column, since a
 *   scrub bar wants horizontal room), Agent Chat as a tall right-hand rail
 *   spanning both rows. This mirrors how video-editing web apps split
 *   canvas/timeline/side-panel, and keeps the timeline directly under the
 *   thing it's scrubbing without competing for vertical space with chat.
 * - Phone width (< 1024px): a single vertical stack, in this order —
 *   **Canvas, then Timeline, then Chat**. This deliberately does *not*
 *   match the IA doc's raw tab numbering (Preview 21, Chat 22, Timeline
 *   23); the reasoning is that Canvas+Timeline are one tight feedback loop
 *   (F-PS-004's "cursor, 현재 샷, 3D frame이 동기화된다") that a creator
 *   needs to reach without scrolling past a chat log first, while Agent
 *   Chat (a shell in this milestone, and likely to grow long once it's
 *   live) is the thing worth pushing below the fold. Nothing is hidden
 *   behind a tab, so every control stays reachable by scrolling and by
 *   keyboard — no pane is ever inaccessible on a phone.
 */

import type { SceneGraph } from "@previz/scene-graph"
import { ActorLegend } from "@/components/studio/actor-legend"
import { AgentChatPanel } from "@/components/studio/agent-chat-panel"
import { PreviewCanvasPanel } from "@/components/studio/preview-canvas-panel"
import { ShotTimeline } from "@/components/studio/shot-timeline"
import { useReducedMotion } from "@/components/studio/use-reduced-motion"
import { useStudioClock } from "@/components/studio/use-studio-clock"

export type StudioShellProps = { graph: SceneGraph }

export function StudioShell({ graph }: StudioShellProps) {
  const reducedMotion = useReducedMotion()
  const clock = useStudioClock(graph.meta.totalDurationSec)

  // Scrubbing (dragging the slider or tapping a shot segment) pauses
  // playback first — standard transport behavior, and it keeps the cursor
  // exactly where the user put it instead of the clock immediately
  // advancing past it.
  function handleScrub(nextT: number): void {
    clock.pause()
    clock.seek(nextT)
  }

  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-6 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:grid-rows-[minmax(0,1fr)_auto] lg:gap-5 lg:overflow-hidden"
    >
      <section
        aria-label="Preview Canvas"
        className="relative h-[62svh] shrink-0 lg:col-start-1 lg:row-start-1 lg:h-auto lg:min-h-0"
      >
        <PreviewCanvasPanel graph={graph} t={clock.t} reducedMotion={reducedMotion} />

        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
          <div className="pointer-events-auto rounded-full bg-black/55 px-3 py-1.5 backdrop-blur-sm">
            <p className="text-xs font-medium text-white">{graph.meta.title}</p>
          </div>
          <div className="pointer-events-auto rounded-full bg-black/55 px-3 py-1.5 backdrop-blur-sm">
            <ActorLegend actors={graph.actors} />
          </div>
        </div>
      </section>

      <section
        aria-label="Shot Timeline"
        className="shrink-0 rounded-3xl bg-card p-4 ring-1 ring-foreground/5 lg:col-start-1 lg:row-start-2 dark:ring-foreground/10"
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

      <section
        aria-label="Agent Chat"
        className="h-[70svh] shrink-0 overflow-hidden rounded-3xl bg-card ring-1 ring-foreground/5 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:h-auto lg:min-h-0 dark:ring-foreground/10"
      >
        <AgentChatPanel />
      </section>
    </div>
  )
}
