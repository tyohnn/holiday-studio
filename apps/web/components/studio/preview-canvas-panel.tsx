"use client"

/**
 * Preview Canvas (PG-PS-002 tab 21 / F-PS-003). Mounts
 * `PrevizCanvas` from `@previz/previz-runtime/react` and wraps it with the
 * three states F-PS-003 requires: loading, ready, and runtime-error (with
 * retry, never destroying the project).
 *
 * `PrevizCanvas` renders a real WebGL `<Canvas>` (via `@react-three/fiber`),
 * so it's dynamically imported with `ssr: false` — this also gives the
 * "loading" state real meaning (the runtime bundle/WebGL context spinning
 * up) instead of a state that never has anything to show.
 */

import dynamic from "next/dynamic"
import { useCallback, useEffect, useRef, useState } from "react"
import { IconAlertTriangle, IconRotateClockwise2 } from "@tabler/icons-react"
import type { SceneGraph } from "@previz/scene-graph"
import { Button } from "@workspace/ui/components/button"
import { CanvasErrorBoundary } from "@/components/studio/canvas-error-boundary"

const PrevizCanvas = dynamic(
  () => import("@previz/previz-runtime/react").then((mod) => mod.PrevizCanvas),
  {
    ssr: false,
    loading: () => <CanvasLoadingState />,
  }
)

function CanvasLoadingState() {
  return (
    <div className="flex h-full w-full items-center justify-center bg-black">
      <div className="flex flex-col items-center gap-2 text-white/60">
        <span
          className="size-2 animate-pulse rounded-full bg-current motion-reduce:animate-none"
          aria-hidden="true"
        />
        <p className="text-xs">프리뷰 준비 중…</p>
      </div>
    </div>
  )
}

function CanvasErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-black p-6">
      <div className="flex max-w-xs flex-col items-center gap-3 text-center">
        <div className="flex size-10 items-center justify-center rounded-full bg-destructive/20 text-destructive">
          <IconAlertTriangle className="size-5" aria-hidden="true" />
        </div>
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium text-white">
            미리보기를 불러오지 못했어요
          </p>
          <p className="text-xs text-white/60">
            프로젝트 데이터는 그대로 안전해요. 다시 시도하면 미리보기만 새로
            불러옵니다.
          </p>
        </div>
        <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
          <IconRotateClockwise2 />
          다시 시도
        </Button>
      </div>
    </div>
  )
}

export type PreviewCanvasPanelProps = {
  graph: SceneGraph
  t: number
  reducedMotion: boolean
}

export function PreviewCanvasPanel({
  graph,
  t,
  reducedMotion,
}: PreviewCanvasPanelProps) {
  // Bumping this both resets the error boundary and remounts `PrevizCanvas`
  // (via `key`) so a WebGL-context-loss or thrown render error gets a fresh
  // canvas on retry — the scene graph itself was never touched (F-PS-003).
  const [resetCount, setResetCount] = useState(0)

  // `docs/architecture/03-runtime.md` §7 lists "WebGL 컨텍스트 손실" as its
  // own failure mode, separate from a thrown render error: "에러 상태로
  // 전환, 프로젝트 데이터는 그대로. 재시도 제공." A context loss is an
  // async browser event dispatched *on* the `<canvas>` element itself —
  // and (verified empirically; some browsers don't bubble it despite the
  // WebGL spec saying it should) it can't be relied on to bubble up to an
  // ancestor. `CanvasErrorBoundary` (a React error boundary) can't see it
  // either way, since nothing throws. So this finds the actual `<canvas>`
  // `PrevizCanvas` renders (via a `MutationObserver`, since it's mounted
  // by a dynamically-imported child with no ref of its own to hand up)
  // and listens on it directly.
  const [contextLost, setContextLost] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let attachedCanvas: HTMLCanvasElement | null = null

    const onContextLost = (event: Event) => {
      // Per the WebGL spec, preventing default signals the browser this
      // context loss is expected to be handled (vs. treated as fatal),
      // which is required for a later `webglcontextrestored` to even fire.
      event.preventDefault()
      setContextLost(true)
    }

    const tryAttach = () => {
      if (attachedCanvas) return
      const canvas = container.querySelector("canvas")
      if (!canvas) return
      attachedCanvas = canvas
      canvas.addEventListener("webglcontextlost", onContextLost)
    }

    tryAttach()
    const observer = new MutationObserver(tryAttach)
    observer.observe(container, { childList: true, subtree: true })

    return () => {
      observer.disconnect()
      attachedCanvas?.removeEventListener("webglcontextlost", onContextLost)
    }
    // Re-attach after every remount (`resetCount`) since retrying swaps in a brand-new `<canvas>`.
  }, [resetCount])

  const retry = useCallback(() => {
    setContextLost(false)
    setResetCount((n) => n + 1)
  }, [])

  return (
    <div
      ref={containerRef}
      className="relative h-full w-full overflow-hidden rounded-3xl bg-black"
    >
      {contextLost ? (
        <CanvasErrorState onRetry={retry} />
      ) : (
        <CanvasErrorBoundary
          resetKey={resetCount}
          fallback={(boundaryRetry) => (
            <CanvasErrorState
              onRetry={() => {
                retry()
                boundaryRetry()
              }}
            />
          )}
        >
          <PrevizCanvas
            key={resetCount}
            graph={graph}
            t={t}
            reducedMotion={reducedMotion}
          />
        </CanvasErrorBoundary>
      )}
    </div>
  )
}
