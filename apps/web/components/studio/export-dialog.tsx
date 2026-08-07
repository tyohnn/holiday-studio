"use client"

/**
 * Guide Video Export (F-PS-008 / US-PS-008), opened from the Studio Actions
 * area (PG-PS-002 "Actions | Export / Share / History | 모달로 분기").
 *
 * All the actual work — `@previz/previz-runtime/capture`'s `encodePreviz`,
 * driven off `PrevizCanvas`'s live `gl`/`scene`/`camera` — happens behind
 * `requestExport` (`PreviewCanvasPanel`'s imperative handle; see that file's
 * header for the `flushSync` mechanics `03-runtime.md` §6 asks for). This
 * component only owns the F-PS-008 state machine
 * (`lib/studio/export-state-machine.ts`) and the surrounding UI: it never
 * touches `graph`, `gl`, or three.js directly, so a failure here — or a
 * failure inside `encodePreviz` — cannot corrupt the project (F-PS-008
 * 데이터 규칙 / 인수 조건: "실패 후 프로젝트 손상 없이 재시도한다").
 */

import { useEffect, useReducer, useRef } from "react"
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconDownload,
  IconLoader2,
  IconMovie,
  IconPlayerStopFilled,
} from "@tabler/icons-react"
import type { SceneGraph } from "@previz/scene-graph"
import { PrevizExportError, type EncodePrevizResult } from "@previz/previz-runtime/capture"
import { computeTotalFrames } from "@previz/previz-runtime"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog"
import {
  Progress,
  ProgressLabel,
  ProgressValue,
} from "@workspace/ui/components/progress"

import {
  trackExportFailedAction,
  trackExportStartedAction,
  trackExportSucceededAction,
} from "@/app/studio/[projectId]/analytics-actions"
import {
  exportReducer,
  initialExportState,
} from "@/lib/studio/export-state-machine"
import { toExportReasonCode } from "@/lib/studio/export-analytics"
import type { RequestExportOptions } from "@/components/studio/preview-canvas-panel"

/**
 * Wall-clock reference for F-PS-011's `elapsed_ms` properties. A bare
 * `Date.now()` call textually inside a component body trips
 * `react-hooks/purity` (it can't tell "only ever runs from an event
 * handler" from "runs during render" by static analysis alone) — same
 * reasoning `use-studio-clock.ts`'s module-level `now()` already applies
 * to `performance.now()`.
 */
const now = (): number => Date.now()

export type ExportDialogProps = {
  projectId: string
  graph: SceneGraph
  /** `null` for read-only fixture scenes — export still works (it only ever reads `graph`), it just has no persisted version to pin, so a `ready` result can never go `expired`. */
  latestVersionId: string | null
  /** Keeps the trigger disabled until `PrevizCanvas`'s `onReady` has actually fired — see `PreviewCanvasPanel`'s `onCanvasReady`. */
  canvasReady: boolean
  requestExport: (options: RequestExportOptions) => Promise<EncodePrevizResult>
}

function describeExportFailure(reason: string): string {
  switch (reason) {
    case "unsupported":
      return "이 브라우저는 guide video export를 지원하지 않아요. 최신 Chrome에서 다시 시도해 주세요."
    case "encode-error":
      return "인코딩 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요."
    default:
      return "내보내기 중 문제가 발생했어요. 잠시 후 다시 시도해 주세요."
  }
}

function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))}KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)}MB`
}

export function ExportDialog({
  projectId,
  graph,
  latestVersionId,
  canvasReady,
  requestExport,
}: ExportDialogProps) {
  const [state, dispatch] = useReducer(exportReducer, initialExportState)
  const abortControllerRef = useRef<AbortController | null>(null)
  // Wall-clock reference for `export_succeeded`/`export_failed`'s
  // `elapsed_ms` (F-PS-011) — set at the same moment `export_started`
  // fires, read back at whichever terminal event follows.
  const exportStartedAtRef = useRef<number | null>(null)
  // Every `ready`/`expired` state hands out `URL.createObjectURL` handles
  // (video + sidecar) — tracked here so a new attempt, or unmount, always
  // revokes the previous pair instead of leaking them.
  const objectUrlsRef = useRef<{ url: string; sidecarUrl: string } | null>(null)

  useEffect(() => {
    return () => {
      if (objectUrlsRef.current) {
        URL.revokeObjectURL(objectUrlsRef.current.url)
        URL.revokeObjectURL(objectUrlsRef.current.sidecarUrl)
      }
    }
  }, [])

  // F-PS-008 데이터 규칙: "export는 요청 당시 immutable version을 사용" — if
  // the project moves to a new version while a `ready` export is still
  // showing, that download no longer represents the current scene.
  useEffect(() => {
    dispatch({ type: "version_changed", versionId: latestVersionId })
  }, [latestVersionId])

  function revokeCurrentUrls() {
    if (objectUrlsRef.current) {
      URL.revokeObjectURL(objectUrlsRef.current.url)
      URL.revokeObjectURL(objectUrlsRef.current.sidecarUrl)
      objectUrlsRef.current = null
    }
  }

  async function startExport() {
    if (state.status === "queued" || state.status === "rendering") return
    revokeCurrentUrls()
    dispatch({ type: "start" })
    exportStartedAtRef.current = now()
    // F-PS-011: nothing to attach `version_seq` to for a read-only fixture
    // scene (`latestVersionId === null` — see this component's own doc
    // comment) — skip the round-trip rather than firing an event the
    // server action would just no-op on anyway.
    if (latestVersionId) {
      void trackExportStartedAction(projectId, latestVersionId)
    }

    const controller = new AbortController()
    abortControllerRef.current = controller
    const totalFrames = computeTotalFrames(graph.meta.totalDurationSec, graph.meta.fps)

    try {
      const result = await requestExport({
        signal: controller.signal,
        onProgress: (progress) => {
          dispatch({ type: "progress", progress, totalFrames })
        },
      })

      const url = URL.createObjectURL(result.blob)
      const sidecarBlob = new Blob([JSON.stringify(result.sidecar, null, 2)], {
        type: "application/json",
      })
      const sidecarUrl = URL.createObjectURL(sidecarBlob)
      objectUrlsRef.current = { url, sidecarUrl }

      dispatch({
        type: "succeeded",
        format: result.format,
        url,
        sizeBytes: result.blob.size,
        sidecarUrl,
        forVersionId: latestVersionId,
      })
      if (latestVersionId) {
        void trackExportSucceededAction(
          projectId,
          latestVersionId,
          now() - (exportStartedAtRef.current ?? now()),
          result.blob.size,
          durationSec
        )
      }
    } catch (error) {
      if (error instanceof PrevizExportError && error.reason === "cancelled") {
        dispatch({ type: "cancelled" })
        return
      }
      if (latestVersionId) {
        void trackExportFailedAction(
          projectId,
          latestVersionId,
          now() - (exportStartedAtRef.current ?? now()),
          toExportReasonCode(error instanceof PrevizExportError ? error.reason : "unknown")
        )
      }
      const reason = error instanceof PrevizExportError ? error.reason : "unknown"
      dispatch({ type: "failed", reason, message: describeExportFailure(reason) })
    } finally {
      abortControllerRef.current = null
    }
  }

  function cancelExport() {
    abortControllerRef.current?.abort()
  }

  function resetExport() {
    revokeCurrentUrls()
    dispatch({ type: "reset" })
  }

  const durationSec = graph.meta.totalDurationSec
  const fps = graph.meta.fps

  return (
    <Dialog
      onOpenChange={(open) => {
        // Leaving a finished/failed export behind when the dialog is
        // reopened would show stale progress from a previous run — not
        // while actively rendering, so a click-away never kills an
        // in-flight capture.
        if (!open && state.status !== "queued" && state.status !== "rendering") {
          resetExport()
        }
      }}
    >
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={!canvasReady}
          />
        }
      >
        <IconMovie />
        MP4로 내보내기
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Guide Video Export</DialogTitle>
          <DialogDescription>
            현재 버전을 9:16 무음 MP4로 내보내요. {durationSec}초 · {fps}fps · 1080×1920.
          </DialogDescription>
        </DialogHeader>

        {state.status === "idle" && (
          <p className="text-sm text-muted-foreground">
            외부 영상 생성 모델의 구조 레퍼런스로 쓸 수 있는 guide video를 만들어요.
          </p>
        )}

        {state.status === "queued" && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 rounded-2xl bg-muted/60 p-3 text-sm text-muted-foreground"
          >
            <IconLoader2 className="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
            내보내기를 준비하고 있어요…
          </div>
        )}

        {state.status === "rendering" && (
          // `Progress` (packages/ui) already appends its own `ProgressTrack`
          // + `ProgressIndicator` after `children` — only the label/value
          // row belongs here, not a second track.
          <Progress value={Math.round(state.progress * 100)}>
            <div className="flex w-full items-center justify-between">
              <ProgressLabel>인코딩 중</ProgressLabel>
              <ProgressValue>
                {() => `${state.frame} / ${state.totalFrames} 프레임`}
              </ProgressValue>
            </div>
          </Progress>
        )}

        {state.status === "ready" && (
          <div className="flex flex-col gap-3">
            <div className="flex items-start gap-2 rounded-2xl bg-emerald-500/10 p-3 text-emerald-700 dark:text-emerald-400">
              <IconCircleCheck className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div className="flex flex-col gap-0.5 text-sm">
                <span>
                  {state.format === "mp4"
                    ? "MP4(H.264)로 내보냈어요."
                    : "이 브라우저는 MP4 대신 WebM으로 내보냈어요."}
                </span>
                <span className="text-xs text-emerald-700/80 dark:text-emerald-400/80">
                  {formatBytes(state.sizeBytes)}
                  {state.format === "webm" &&
                    " · 최신 Chrome에서 다시 시도하면 MP4로 받을 수 있어요."}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                nativeButton={false}
                render={<a href={state.url} download={`previz.${state.format}`} />}
              >
                <IconDownload />
                {state.format === "mp4" ? "MP4 다운로드" : "WebM 다운로드"}
              </Button>
              <Button
                size="sm"
                variant="outline"
                nativeButton={false}
                render={<a href={state.sidecarUrl} download="previz-actors.json" />}
              >
                actor mapping (JSON)
              </Button>
            </div>
          </div>
        )}

        {state.status === "expired" && (
          <div className="flex items-start gap-2 rounded-2xl bg-amber-500/10 p-3 text-amber-700 dark:text-amber-400">
            <IconAlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span className="text-sm">
              장면이 그 사이 수정돼서 이 파일은 더 이상 최신 버전이 아니에요. 다시 내보내 주세요.
            </span>
          </div>
        )}

        {state.status === "failed" && (
          <div className="flex items-start gap-2 rounded-2xl bg-destructive/10 p-3 text-destructive">
            <IconAlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span className="text-sm">{state.message}</span>
          </div>
        )}

        <DialogFooter>
          {(state.status === "queued" || state.status === "rendering") && (
            <Button type="button" variant="outline" onClick={cancelExport}>
              <IconPlayerStopFilled />
              취소
            </Button>
          )}
          {(state.status === "idle" || state.status === "failed" || state.status === "expired") && (
            <Button type="button" onClick={startExport}>
              <IconMovie />
              {state.status === "idle" ? "내보내기 시작" : "다시 내보내기"}
            </Button>
          )}
          {state.status === "ready" && (
            <Button type="button" variant="outline" onClick={startExport}>
              <IconMovie />
              다시 내보내기
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
