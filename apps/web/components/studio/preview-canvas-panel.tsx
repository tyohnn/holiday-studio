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
 *
 * This is also the one place in the component tree that holds a live
 * `PrevizReadyState` (`gl`/`scene`/`camera`) — `03-runtime.md` §6's export
 * seam. `requestExport` (exposed via `ref`, see `PreviewCanvasHandle`)
 * drives `@previz/previz-runtime/capture`'s `encodePreviz` using exactly
 * that handle: `applyFrame` sets `captureT` and flushes synchronously so
 * `PrevizCanvas`'s `useLayoutEffect`s (`CameraRig`/`ActorRig`) apply the new
 * frame to the *live* three.js objects before `gl.render()` is called —
 * never through R3F's `useFrame`/rAF loop, which stays preview-only.
 * `captureT` (not the panel's own `t` prop) is what actually reaches
 * `PrevizCanvas` while a capture is running, so a synchronous re-render
 * during export never fights with the playback clock still ticking `t` in
 * the background; `requestExport`'s `finally` clears `captureT` so preview
 * playback resumes exactly where the clock already is.
 */

import dynamic from "next/dynamic"
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react"
import { flushSync } from "react-dom"
import { IconAlertTriangle, IconRotateClockwise2 } from "@tabler/icons-react"
import type { SceneGraph } from "@previz/scene-graph"
import {
  encodePreviz,
  PrevizExportError,
  type CameraLike,
  type EncodePrevizResult,
} from "@previz/previz-runtime/capture"
import type { PrevizReadyState } from "@previz/previz-runtime/react"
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
  /**
   * Fires once `PrevizCanvas`'s `onReady` handle has arrived (see
   * `PrevizCanvas`'s doc comment). Lets a caller (the Export control) keep
   * its trigger disabled until `requestExport` can actually succeed,
   * instead of surfacing a "not ready" failure after the fact.
   */
  onCanvasReady?: () => void
}

/**
 * What `requestExport` needs beyond `graph` (already known to this panel) —
 * mirrors `EncodePrevizOptions` minus `gl`/`scene`/`camera`/`applyFrame`
 * (this panel supplies those from its own `onReady` handle) and minus
 * `reducedMotion` (deliberately *not* caller-overridable here — this panel
 * always exports with the same `reducedMotion` prop it's already rendering
 * preview with, so the captured file can never disagree with what
 * `CameraRig`'s `useLayoutEffect` is actually applying to the live camera
 * during the capture loop).
 */
export type RequestExportOptions = {
  onProgress?: (progress: number) => void
  signal?: AbortSignal
}

export type PreviewCanvasHandle = {
  /**
   * F-PS-008 export entry point. Rejects with `PrevizExportError` (reason
   * `"unsupported"`) if the canvas hasn't finished mounting yet — callers
   * (the Export dialog) should keep the trigger disabled until preview is
   * visibly ready, so this is a defensive guard, not the primary UX.
   */
  requestExport(options: RequestExportOptions): Promise<EncodePrevizResult>
}

export const PreviewCanvasPanel = forwardRef<
  PreviewCanvasHandle,
  PreviewCanvasPanelProps
>(function PreviewCanvasPanel({ graph, t, reducedMotion, onCanvasReady }, ref) {
  // Bumping this both resets the error boundary and remounts `PrevizCanvas`
  // (via `key`) so a WebGL-context-loss or thrown render error gets a fresh
  // canvas on retry — the scene graph itself was never touched (F-PS-003).
  const [resetCount, setResetCount] = useState(0)

  // The live `WebGLRenderer`/`Scene`/`Camera` handle from `PrevizCanvas`'s
  // `onReady` (03-runtime.md §6). A ref, not state — export doesn't need a
  // re-render when this arrives, and swapping it on every `retry()` must
  // not itself trigger extra renders.
  const readyRef = useRef<PrevizReadyState | null>(null)

  // While non-null, this drives `PrevizCanvas`'s `t` prop instead of the
  // panel's own `t` (the playback clock) — see the file header. `null`
  // means "not currently capturing", i.e. normal live preview.
  const [captureT, setCaptureT] = useState<number | null>(null)
  const effectiveT = captureT ?? t

  useImperativeHandle(
    ref,
    () => ({
      async requestExport(options: RequestExportOptions) {
        const readyState = readyRef.current
        if (!readyState) {
          throw new PrevizExportError(
            "unsupported",
            "미리보기 캔버스가 아직 준비되지 않았어요."
          )
        }

        try {
          return await encodePreviz({
            graph,
            gl: readyState.gl,
            scene: readyState.scene,
            // `PrevizReadyState.camera` is typed as the base `THREE.Camera`
            // (see `PrevizCanvas.tsx`), but `PrevizCanvas` only ever asks
            // R3F for a `PerspectiveCamera` (`camera={{ fov, near, far }}`),
            // which does have `aspect`/`updateProjectionMatrix` —
            // `CameraLike`'s actual runtime requirements. `forceExportResolution`
            // (`resolution.ts`) already guards both members as optional, so
            // this cast can't silently skip that logic even if it were ever
            // wrong.
            camera: readyState.camera as unknown as CameraLike,
            // Ignores the returned `FrameState` — `PrevizCanvas` already
            // derives it from `t` via `evaluate()` internally
            // (`useMemo(() => evaluate(graph, t, ...), [graph, t, ...])`);
            // this only needs to move `t` and force a synchronous commit
            // so `CameraRig`/`ActorRig`'s `useLayoutEffect`s apply the new
            // frame before `encodePreviz` calls `gl.render()`.
            applyFrame: (_frame, frameT) => {
              flushSync(() => setCaptureT(frameT))
            },
            onProgress: options.onProgress,
            signal: options.signal,
            reducedMotion,
          })
        } finally {
          // Always hand control back to the playback clock, whether the
          // capture succeeded, failed, or was cancelled — a failed export
          // must not leave the live preview stuck on a mid-capture frame.
          setCaptureT(null)
        }
      },
    }),
    [graph, reducedMotion]
  )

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
            t={effectiveT}
            reducedMotion={reducedMotion}
            onReady={(state) => {
              readyRef.current = state
              onCanvasReady?.()
            }}
          />
        </CanvasErrorBoundary>
      )}
    </div>
  )
})
