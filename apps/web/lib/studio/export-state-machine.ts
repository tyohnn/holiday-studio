/**
 * F-PS-008's export state machine, taken verbatim from the Notion spec
 * (`docs/audit/00-summary.md` §G-2 flags it as missing entirely):
 * "상태 정의 — idle, queued, rendering, ready, failed, expired". Kept as a
 * pure reducer with no React, no DOM, and no `@previz/previz-runtime/capture`
 * import, so transitions and the progress math are unit-testable without
 * jsdom or WebCodecs (`AGENTS.md`'s "결정론이 전제다" / D-10 TDD discipline).
 *
 * `queued` covers the gap between the user clicking Export and the first
 * `onProgress` callback from `encodePreviz` (packages/previz-runtime/src/
 * capture/encode.ts) — capability detection and the first `applyFrame`
 * round-trip happen in there. `rendering` carries the exact `f/totalFrames`
 * progress F-PS-008 asks for. `expired` exists because export pins an
 * *immutable* version at request time (F-PS-008 데이터 규칙) — if the user
 * revises the scene again while a `ready` export is still sitting there, the
 * downloadable file no longer represents the current version, and showing
 * it as still "ready" would be misleading.
 */

export type ExportFormat = "mp4" | "webm"

export type ExportReadyPayload = {
  format: ExportFormat
  /** `URL.createObjectURL(blob)` — revoked when the state moves off `ready`/`expired`. */
  url: string
  sizeBytes: number
  /** `URL.createObjectURL(new Blob([JSON.stringify(sidecar)]))` — the actor-identity metadata (F-PS-006 / US-PS-008 "actor mapping을 보존할 수 있는 메타데이터 구조"). */
  sidecarUrl: string
  /**
   * The version this export was pinned to. `null` for read-only fixture
   * scenes (`StudioShell`'s `readOnly`), which have no persisted version to
   * pin against and therefore can never go stale.
   */
  forVersionId: string | null
}

export type ExportState =
  | { status: "idle" }
  | { status: "queued" }
  | { status: "rendering"; frame: number; totalFrames: number; progress: number }
  | ({ status: "ready" } & ExportReadyPayload)
  | { status: "failed"; reason: string; message: string }
  | { status: "expired" }

export type ExportEvent =
  | { type: "start" }
  | { type: "progress"; progress: number; totalFrames: number }
  | ({ type: "succeeded" } & ExportReadyPayload)
  | { type: "failed"; reason: string; message: string }
  | { type: "cancelled" }
  | { type: "reset" }
  | { type: "version_changed"; versionId: string | null }

export const initialExportState: ExportState = { status: "idle" }

/**
 * `encodePreviz` always calls `onProgress(f / totalFrames)` (never a
 * fabricated ratio), so `progress * totalFrames` recovers the exact integer
 * frame index it was derived from — this is what lets the UI show the
 * literal "f/totalFrames" text the spec asks for from a callback that only
 * hands back the ratio.
 */
export function frameFromProgress(progress: number, totalFrames: number): number {
  if (totalFrames <= 0) return 0
  return Math.min(totalFrames, Math.max(0, Math.round(progress * totalFrames)))
}

export function exportReducer(state: ExportState, event: ExportEvent): ExportState {
  switch (event.type) {
    case "start":
      return { status: "queued" }

    case "progress":
      return {
        status: "rendering",
        frame: frameFromProgress(event.progress, event.totalFrames),
        totalFrames: event.totalFrames,
        progress: event.progress,
      }

    case "succeeded":
      return {
        status: "ready",
        format: event.format,
        url: event.url,
        sizeBytes: event.sizeBytes,
        sidecarUrl: event.sidecarUrl,
        forVersionId: event.forVersionId,
      }

    case "failed":
      return { status: "failed", reason: event.reason, message: event.message }

    // A user-initiated cancel is not a failure — F-PS-008's failure/retry
    // language is for things that went wrong, not things the user chose to
    // stop. Returning to `idle` (not `failed`) means "다시 시도" and "취소
    // 후 새로 시작" look identical to the reducer, which is correct: both
    // are just "start over".
    case "cancelled":
      return { status: "idle" }

    case "reset":
      return { status: "idle" }

    case "version_changed":
      if (
        state.status === "ready" &&
        state.forVersionId !== null &&
        state.forVersionId !== event.versionId
      ) {
        return { status: "expired" }
      }
      return state

    default:
      return state
  }
}
