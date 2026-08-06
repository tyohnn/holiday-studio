import { describe, expect, it } from "vitest"

import {
  exportReducer,
  frameFromProgress,
  initialExportState,
  type ExportState,
} from "@/lib/studio/export-state-machine"

describe("F-PS-008 · export state machine", () => {
  it("F-PS-008 · idle → queued on start", () => {
    expect(exportReducer(initialExportState, { type: "start" })).toEqual({
      status: "queued",
    })
  })

  it("F-PS-008 · queued → rendering, progress가 정확히 f/totalFrames로 보고된다", () => {
    const totalFrames = 96
    const f = 12
    const state = exportReducer(
      { status: "queued" },
      { type: "progress", progress: f / totalFrames, totalFrames }
    )
    expect(state).toEqual({
      status: "rendering",
      frame: 12,
      totalFrames: 96,
      progress: 0.125,
    })
  })

  it("F-PS-008 · frameFromProgress는 progress * totalFrames를 반올림해 정확한 frame index를 복원한다", () => {
    for (let f = 0; f <= 96; f++) {
      expect(frameFromProgress(f / 96, 96)).toBe(f)
    }
  })

  it("F-PS-008 · frameFromProgress는 totalFrames가 0 이하일 때 0을 반환한다", () => {
    expect(frameFromProgress(0.5, 0)).toBe(0)
    expect(frameFromProgress(0.5, -3)).toBe(0)
  })

  it("F-PS-008 · rendering → ready, 실제로 반환된 format(mp4/webm)을 그대로 반영한다", () => {
    const rendering: ExportState = {
      status: "rendering",
      frame: 96,
      totalFrames: 96,
      progress: 1,
    }
    const readyWebm = exportReducer(rendering, {
      type: "succeeded",
      format: "webm",
      url: "blob:webm",
      sizeBytes: 1024,
      sidecarUrl: "blob:sidecar",
      forVersionId: "v-1",
    })
    expect(readyWebm).toEqual({
      status: "ready",
      format: "webm",
      url: "blob:webm",
      sizeBytes: 1024,
      sidecarUrl: "blob:sidecar",
      forVersionId: "v-1",
    })
  })

  it("F-PS-008 · 실패 후 프로젝트 손상 없이 재시도한다 — failed → reset은 idle로 돌아가 새 시도를 허용한다", () => {
    const failed: ExportState = {
      status: "failed",
      reason: "encode-error",
      message: "인코딩 중 오류가 발생했어요.",
    }
    expect(exportReducer(failed, { type: "reset" })).toEqual({ status: "idle" })
  })

  it("F-PS-008 · rendering → failed는 reason과 message를 보존한다", () => {
    const rendering: ExportState = {
      status: "rendering",
      frame: 10,
      totalFrames: 96,
      progress: 10 / 96,
    }
    const failed = exportReducer(rendering, {
      type: "failed",
      reason: "encode-error",
      message: "VideoEncoder가 오류를 보고했어요.",
    })
    expect(failed).toEqual({
      status: "failed",
      reason: "encode-error",
      message: "VideoEncoder가 오류를 보고했어요.",
    })
  })

  it("F-PS-008 · 취소는 실패가 아니라 idle로 돌아간다 (재시도와 동일한 시작점)", () => {
    const rendering: ExportState = {
      status: "rendering",
      frame: 40,
      totalFrames: 96,
      progress: 40 / 96,
    }
    expect(exportReducer(rendering, { type: "cancelled" })).toEqual({ status: "idle" })
  })

  it("F-PS-008 · export는 요청 당시 immutable version을 사용 — 이후 새 버전이 생기면 ready 결과는 expired로 전환된다", () => {
    const ready: ExportState = {
      status: "ready",
      format: "mp4",
      url: "blob:mp4",
      sizeBytes: 2048,
      sidecarUrl: "blob:sidecar",
      forVersionId: "v-1",
    }
    const next = exportReducer(ready, { type: "version_changed", versionId: "v-2" })
    expect(next).toEqual({ status: "expired" })
  })

  it("F-PS-008 · 같은 버전으로의 version_changed 이벤트는 ready 상태를 유지한다", () => {
    const ready: ExportState = {
      status: "ready",
      format: "mp4",
      url: "blob:mp4",
      sizeBytes: 2048,
      sidecarUrl: "blob:sidecar",
      forVersionId: "v-1",
    }
    const next = exportReducer(ready, { type: "version_changed", versionId: "v-1" })
    expect(next).toEqual(ready)
  })

  it("F-PS-008 · forVersionId가 null인 export(fixture 데모 씬)는 version_changed로 만료되지 않는다", () => {
    const ready: ExportState = {
      status: "ready",
      format: "mp4",
      url: "blob:mp4",
      sizeBytes: 2048,
      sidecarUrl: "blob:sidecar",
      forVersionId: null,
    }
    const next = exportReducer(ready, { type: "version_changed", versionId: "anything" })
    expect(next).toEqual(ready)
  })

  it("F-PS-008 · idle/queued/failed/expired 상태에서 온 version_changed는 아무것도 바꾸지 않는다", () => {
    const states: ExportState[] = [
      { status: "idle" },
      { status: "queued" },
      { status: "failed", reason: "unsupported", message: "지원하지 않아요." },
      { status: "expired" },
    ]
    for (const state of states) {
      expect(exportReducer(state, { type: "version_changed", versionId: "v-2" })).toEqual(state)
    }
  })
})
