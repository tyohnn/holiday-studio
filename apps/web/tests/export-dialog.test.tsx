import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { alleyEncounter } from "@previz/scene-graph/fixtures"
import { PrevizExportError, type EncodePrevizResult } from "@previz/previz-runtime/capture"

import { ExportDialog } from "@/components/studio/export-dialog"

// F-PS-011 `export_started`/`export_succeeded`/`export_failed` — fired via
// Server Actions (`@/app/studio/[projectId]/analytics-actions`), since the
// analytics sink is server-only and this dialog runs client-side.
const trackExportStartedActionMock = vi.fn()
const trackExportSucceededActionMock = vi.fn()
const trackExportFailedActionMock = vi.fn()
vi.mock("@/app/studio/[projectId]/analytics-actions", () => ({
  trackExportStartedAction: (...args: unknown[]) => trackExportStartedActionMock(...args),
  trackExportSucceededAction: (...args: unknown[]) => trackExportSucceededActionMock(...args),
  trackExportFailedAction: (...args: unknown[]) => trackExportFailedActionMock(...args),
}))

/**
 * F-PS-008 / US-PS-008 · Guide Video Export dialog. `ExportDialog` never
 * imports `@previz/previz-runtime/capture`'s `encodePreviz` itself for the
 * actual capture — it receives `requestExport` as a prop (the real wiring
 * is `PreviewCanvasPanel`'s imperative handle via `StudioActions`), so this
 * suite drives the F-PS-008 state machine end-to-end through a controllable
 * fake, exactly like `docs/architecture/03-runtime.md` §6 describes the
 * seam. No WebGL/canvas involved — this environment (jsdom) cannot draw,
 * only exercise the surrounding React/DOM state machine.
 *
 * jsdom (verified against the installed jsdom@30) does not implement
 * `URL.createObjectURL`/`revokeObjectURL` at all — real browsers do, so
 * this is a test-environment gap, not a component bug. Stubbed here only
 * (not in the shared `tests/setup/vitest-setup.ts`, which other work in
 * this milestone also relies on) so it can't mask a real regression
 * elsewhere.
 */
if (typeof URL.createObjectURL !== "function") {
  URL.createObjectURL = vi.fn(() => `blob:mock-${Math.random().toString(36).slice(2)}`)
}
if (typeof URL.revokeObjectURL !== "function") {
  URL.revokeObjectURL = vi.fn()
}

const graph = alleyEncounter // 9s total, per tests/timeline.test.ts's comment; fps from schema (24)

function makeBlob(type: string) {
  return new Blob([new Uint8Array([1, 2, 3])], { type })
}

describe("F-PS-008 · Export dialog", () => {
  beforeEach(() => {
    trackExportStartedActionMock.mockReset().mockResolvedValue(undefined)
    trackExportSucceededActionMock.mockReset().mockResolvedValue(undefined)
    trackExportFailedActionMock.mockReset().mockResolvedValue(undefined)
  })

  it("F-PS-008 · 캔버스가 준비되지 않으면 내보내기 트리거가 비활성화된다", () => {
    render(
      <ExportDialog
        projectId="p1"
        graph={graph}
        latestVersionId="v1"
        canvasReady={false}
        requestExport={vi.fn()}
      />
    )
    expect(screen.getByRole("button", { name: /MP4로 내보내기/ })).toBeDisabled()
  })

  it("F-PS-008 · idle → queued → rendering(f/totalFrames) → ready, 실제 반환된 format을 표시한다", async () => {
    const totalFrames = 24 * graph.meta.totalDurationSec
    let resolveExport: (r: EncodePrevizResult) => void = () => {}
    const requestExport = vi.fn(
      (options: { onProgress?: (p: number) => void }) =>
        new Promise<EncodePrevizResult>((resolve) => {
          resolveExport = resolve
          // First progress tick, synchronously observable before resolving.
          options.onProgress?.(12 / totalFrames)
        })
    )

    const user = userEvent.setup()
    render(
      <ExportDialog
        projectId="p1"
        graph={graph}
        latestVersionId="v1"
        canvasReady={true}
        requestExport={requestExport}
      />
    )

    await user.click(screen.getByRole("button", { name: /MP4로 내보내기/ }))
    await user.click(await screen.findByRole("button", { name: "내보내기 시작" }))

    expect(requestExport).toHaveBeenCalledTimes(1)
    expect(await screen.findByText(`12 / ${totalFrames} 프레임`)).toBeInTheDocument()

    resolveExport({
      format: "mp4",
      blob: makeBlob("video/mp4"),
      sidecar: {
        graphId: graph.id,
        fps: graph.meta.fps,
        width: 1080,
        height: 1920,
        totalFrames,
        durationSec: graph.meta.totalDurationSec,
        format: "mp4",
        codec: "avc1.640028",
        actors: [],
      },
    })

    expect(await screen.findByText("MP4(H.264)로 내보냈어요.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /MP4 다운로드/ })).toHaveAttribute(
      "download",
      "previz.mp4"
    )
  })

  it("F-PS-008 · webm fallback으로 끝나면 실제 포맷을 misleading 없이 그대로 알린다", async () => {
    const requestExport = vi.fn(
      async (): Promise<EncodePrevizResult> => ({
        format: "webm",
        blob: makeBlob("video/webm"),
        sidecar: {
          graphId: graph.id,
          fps: graph.meta.fps,
          width: 1080,
          height: 1920,
          totalFrames: 1,
          durationSec: graph.meta.totalDurationSec,
          format: "webm",
          codec: "vp9",
          actors: [],
        },
      })
    )

    const user = userEvent.setup()
    render(
      <ExportDialog
        projectId="p1"
        graph={graph}
        latestVersionId="v1"
        canvasReady={true}
        requestExport={requestExport}
      />
    )

    await user.click(screen.getByRole("button", { name: /MP4로 내보내기/ }))
    await user.click(await screen.findByRole("button", { name: "내보내기 시작" }))

    expect(
      await screen.findByText("이 브라우저는 MP4 대신 WebM으로 내보냈어요.")
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /WebM 다운로드/ })).toHaveAttribute(
      "download",
      "previz.webm"
    )
  })

  it("F-PS-008 · 실패 후 프로젝트 손상 없이 재시도한다 — 실패 메시지를 보여주고 재시도 버튼으로 새 시도를 시작한다", async () => {
    const requestExport = vi
      .fn()
      .mockRejectedValueOnce(
        new PrevizExportError("encode-error", "VideoEncoder가 오류를 보고했어요.")
      )
      .mockResolvedValueOnce({
        format: "mp4",
        blob: makeBlob("video/mp4"),
        sidecar: {
          graphId: graph.id,
          fps: graph.meta.fps,
          width: 1080,
          height: 1920,
          totalFrames: 1,
          durationSec: graph.meta.totalDurationSec,
          format: "mp4",
          codec: "avc1.640028",
          actors: [],
        },
      })

    const user = userEvent.setup()
    render(
      <ExportDialog
        projectId="p1"
        graph={graph}
        latestVersionId="v1"
        canvasReady={true}
        requestExport={requestExport}
      />
    )

    await user.click(screen.getByRole("button", { name: /MP4로 내보내기/ }))
    await user.click(await screen.findByRole("button", { name: "내보내기 시작" }))

    expect(
      await screen.findByText("인코딩 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요.")
    ).toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "다시 내보내기" }))

    await waitFor(() => expect(requestExport).toHaveBeenCalledTimes(2))
    expect(await screen.findByText("MP4(H.264)로 내보냈어요.")).toBeInTheDocument()
  })

  it("F-PS-008 · 취소하면 실패가 아니라 idle로 돌아간다", async () => {
    let capturedSignal: AbortSignal | undefined
    const requestExport = vi.fn(
      (options: { signal?: AbortSignal }) =>
        new Promise<EncodePrevizResult>((_resolve, reject) => {
          capturedSignal = options.signal
          options.signal?.addEventListener("abort", () => {
            reject(new PrevizExportError("cancelled", "Export was cancelled."))
          })
        })
    )

    const user = userEvent.setup()
    render(
      <ExportDialog
        projectId="p1"
        graph={graph}
        latestVersionId="v1"
        canvasReady={true}
        requestExport={requestExport}
      />
    )

    await user.click(screen.getByRole("button", { name: /MP4로 내보내기/ }))
    await user.click(await screen.findByRole("button", { name: "내보내기 시작" }))

    const cancelButton = await screen.findByRole("button", { name: "취소" })
    expect(capturedSignal?.aborted).toBe(false)
    await user.click(cancelButton)

    await waitFor(() => expect(capturedSignal?.aborted).toBe(true))
    expect(await screen.findByRole("button", { name: "내보내기 시작" })).toBeInTheDocument()
  })

  it("F-PS-008 · export는 요청 당시 immutable version을 사용 — 버전이 바뀌면 ready 결과가 expired로 전환된다", async () => {
    const requestExport = vi.fn(
      async (): Promise<EncodePrevizResult> => ({
        format: "mp4",
        blob: makeBlob("video/mp4"),
        sidecar: {
          graphId: graph.id,
          fps: graph.meta.fps,
          width: 1080,
          height: 1920,
          totalFrames: 1,
          durationSec: graph.meta.totalDurationSec,
          format: "mp4",
          codec: "avc1.640028",
          actors: [],
        },
      })
    )

    const user = userEvent.setup()
    const { rerender } = render(
      <ExportDialog
        projectId="p1"
        graph={graph}
        latestVersionId="v1"
        canvasReady={true}
        requestExport={requestExport}
      />
    )

    await user.click(screen.getByRole("button", { name: /MP4로 내보내기/ }))
    await user.click(await screen.findByRole("button", { name: "내보내기 시작" }))
    expect(await screen.findByText("MP4(H.264)로 내보냈어요.")).toBeInTheDocument()

    rerender(
      <ExportDialog
        projectId="p1"
        graph={graph}
        latestVersionId="v2"
        canvasReady={true}
        requestExport={requestExport}
      />
    )

    expect(
      await screen.findByText(
        "장면이 그 사이 수정돼서 이 파일은 더 이상 최신 버전이 아니에요. 다시 내보내 주세요."
      )
    ).toBeInTheDocument()
  })
})

describe("F-PS-011 · Export dialog analytics", () => {
  beforeEach(() => {
    trackExportStartedActionMock.mockReset().mockResolvedValue(undefined)
    trackExportSucceededActionMock.mockReset().mockResolvedValue(undefined)
    trackExportFailedActionMock.mockReset().mockResolvedValue(undefined)
  })

  it("F-PS-011 · clicking 내보내기 시작 fires export_started with projectId and the pinned version id", async () => {
    const requestExport = vi.fn(() => new Promise<EncodePrevizResult>(() => {})) // never resolves — only "started" matters here
    const user = userEvent.setup()
    render(
      <ExportDialog projectId="p1" graph={graph} latestVersionId="v1" canvasReady={true} requestExport={requestExport} />
    )

    await user.click(screen.getByRole("button", { name: /MP4로 내보내기/ }))
    await user.click(await screen.findByRole("button", { name: "내보내기 시작" }))

    expect(trackExportStartedActionMock).toHaveBeenCalledWith("p1", "v1")
  })

  it("F-PS-011 · a successful export fires export_succeeded with the real file size and the scene's duration_s", async () => {
    const blob = makeBlob("video/mp4")
    const requestExport = vi.fn(
      async (): Promise<EncodePrevizResult> => ({
        format: "mp4",
        blob,
        sidecar: {
          graphId: graph.id,
          fps: graph.meta.fps,
          width: 1080,
          height: 1920,
          totalFrames: 1,
          durationSec: graph.meta.totalDurationSec,
          format: "mp4",
          codec: "avc1.640028",
          actors: [],
        },
      })
    )

    const user = userEvent.setup()
    render(
      <ExportDialog projectId="p1" graph={graph} latestVersionId="v1" canvasReady={true} requestExport={requestExport} />
    )

    await user.click(screen.getByRole("button", { name: /MP4로 내보내기/ }))
    await user.click(await screen.findByRole("button", { name: "내보내기 시작" }))
    await screen.findByText("MP4(H.264)로 내보냈어요.")

    expect(trackExportSucceededActionMock).toHaveBeenCalledTimes(1)
    const succeededCall = trackExportSucceededActionMock.mock.calls[0]
    if (!succeededCall) throw new Error("expected trackExportSucceededAction to have been called")
    const [projectId, versionId, elapsedMs, fileSizeBytes, durationS] = succeededCall
    expect(projectId).toBe("p1")
    expect(versionId).toBe("v1")
    expect(elapsedMs).toBeGreaterThanOrEqual(0)
    expect(fileSizeBytes).toBe(blob.size)
    expect(durationS).toBe(graph.meta.totalDurationSec)
    expect(trackExportFailedActionMock).not.toHaveBeenCalled()
  })

  it("F-PS-011 · an encode failure fires export_failed with reason_code render_failed (mapped from encode-error)", async () => {
    const requestExport = vi
      .fn()
      .mockRejectedValueOnce(new PrevizExportError("encode-error", "VideoEncoder가 오류를 보고했어요."))

    const user = userEvent.setup()
    render(
      <ExportDialog projectId="p1" graph={graph} latestVersionId="v1" canvasReady={true} requestExport={requestExport} />
    )

    await user.click(screen.getByRole("button", { name: /MP4로 내보내기/ }))
    await user.click(await screen.findByRole("button", { name: "내보내기 시작" }))
    await screen.findByText("인코딩 중 오류가 발생했어요. 잠시 후 다시 시도해 주세요.")

    expect(trackExportFailedActionMock).toHaveBeenCalledTimes(1)
    const failedCall = trackExportFailedActionMock.mock.calls[0]
    if (!failedCall) throw new Error("expected trackExportFailedAction to have been called")
    const [projectId, versionId, elapsedMs, reasonCode] = failedCall
    expect(projectId).toBe("p1")
    expect(versionId).toBe("v1")
    expect(elapsedMs).toBeGreaterThanOrEqual(0)
    expect(reasonCode).toBe("render_failed")
  })

  it("F-PS-011 · cancelling an export never fires export_failed — a user-initiated cancel is not a failure, and ExportReasonCode has no 'cancelled' value", async () => {
    const requestExport = vi.fn(
      (options: { signal?: AbortSignal }) =>
        new Promise<EncodePrevizResult>((_resolve, reject) => {
          options.signal?.addEventListener("abort", () => {
            reject(new PrevizExportError("cancelled", "Export was cancelled."))
          })
        })
    )

    const user = userEvent.setup()
    render(
      <ExportDialog projectId="p1" graph={graph} latestVersionId="v1" canvasReady={true} requestExport={requestExport} />
    )

    await user.click(screen.getByRole("button", { name: /MP4로 내보내기/ }))
    await user.click(await screen.findByRole("button", { name: "내보내기 시작" }))
    await user.click(await screen.findByRole("button", { name: "취소" }))

    await waitFor(() => expect(screen.getByRole("button", { name: "내보내기 시작" })).toBeInTheDocument())
    expect(trackExportFailedActionMock).not.toHaveBeenCalled()
  })

  it("F-PS-011 · a fixture scene (no persisted version) never fires export analytics — there is no version_seq to attach to", async () => {
    const requestExport = vi.fn(
      async (): Promise<EncodePrevizResult> => ({
        format: "mp4",
        blob: makeBlob("video/mp4"),
        sidecar: {
          graphId: graph.id,
          fps: graph.meta.fps,
          width: 1080,
          height: 1920,
          totalFrames: 1,
          durationSec: graph.meta.totalDurationSec,
          format: "mp4",
          codec: "avc1.640028",
          actors: [],
        },
      })
    )

    const user = userEvent.setup()
    render(
      <ExportDialog projectId="alley-encounter" graph={graph} latestVersionId={null} canvasReady={true} requestExport={requestExport} />
    )

    await user.click(screen.getByRole("button", { name: /MP4로 내보내기/ }))
    await user.click(await screen.findByRole("button", { name: "내보내기 시작" }))
    await screen.findByText("MP4(H.264)로 내보냈어요.")

    expect(trackExportStartedActionMock).not.toHaveBeenCalled()
    expect(trackExportSucceededActionMock).not.toHaveBeenCalled()
  })
})
