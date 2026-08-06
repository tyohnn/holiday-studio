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
 *
 * `source` (F-PS-002/F-PS-007): fixtures and stored projects both render
 * the full 3-pane layout below (`kind: "fixture" | "stored"`); a project
 * with no version yet (`kind: "pending"`) renders `GeneratingScreen`
 * instead — there is no graph to hand `PreviewCanvasPanel`/`ShotTimeline`
 * — and `kind: "not_found"` renders a short not-found state. See
 * `lib/studio/scene-source.ts`.
 */

import Link from "next/link"
import { IconMoodEmpty } from "@tabler/icons-react"
import type { SceneGraph, Version } from "@previz/scene-graph"
import { buttonVariants } from "@workspace/ui/components/button"

import { ActorLegend } from "@/components/studio/actor-legend"
import { AgentChatPanel } from "@/components/studio/agent-chat-panel"
import { GeneratingScreen } from "@/components/studio/generating-screen"
import { PreviewCanvasPanel } from "@/components/studio/preview-canvas-panel"
import { ShotTimeline } from "@/components/studio/shot-timeline"
import { useReducedMotion } from "@/components/studio/use-reduced-motion"
import { useStudioClock } from "@/components/studio/use-studio-clock"
import type { SceneSource } from "@/lib/studio/scene-source"

export type StudioShellProps = {
  projectId: string
  source: SceneSource
  initialRunId?: string
}

export function StudioShell({ projectId, source, initialRunId }: StudioShellProps) {
  if (source.kind === "not_found") {
    return <ProjectNotFound />
  }

  if (source.kind === "pending") {
    return (
      <GeneratingScreen projectId={projectId} initialRunId={initialRunId ?? null} />
    )
  }

  const versions: Version[] = source.kind === "stored" ? source.versions : []

  return (
    <StudioReady
      projectId={projectId}
      graph={source.graph}
      versions={versions}
      readOnly={source.kind === "fixture"}
    />
  )
}

function ProjectNotFound() {
  return (
    <div className="flex h-full min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
      <div className="flex size-12 items-center justify-center rounded-2xl bg-muted">
        <IconMoodEmpty className="size-6 text-muted-foreground" aria-hidden="true" />
      </div>
      <p className="text-sm font-medium">이 프로젝트를 찾을 수 없어요</p>
      <p className="max-w-xs text-xs text-muted-foreground">
        존재하지 않거나, 다른 세션에서 만든 프로젝트예요.
      </p>
      <Link href="/" className={buttonVariants({ size: "sm" })}>
        새로 만들기
      </Link>
    </div>
  )
}

type StudioReadyProps = {
  projectId: string
  graph: SceneGraph
  versions: Version[]
  readOnly: boolean
}

function StudioReady({ projectId, graph, versions, readOnly }: StudioReadyProps) {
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
        <AgentChatPanel projectId={projectId} versions={versions} readOnly={readOnly} />
      </section>
    </div>
  )
}
