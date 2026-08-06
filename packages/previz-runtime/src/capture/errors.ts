/**
 * Every failure mode `encodePreviz` can produce is this one typed error,
 * discriminated by `.reason` — never a thrown string, never a bare
 * `Error`. F-PS-008's data rule ("실패는 프로젝트를 손상시키지 않는다 —
 * export는 순수 읽기") is a structural property of this module (it never
 * writes to `graph`), but a caller still needs to tell "no codec support"
 * apart from "user hit cancel" apart from "the encoder itself broke" to
 * show the right retry UI.
 */
export type ExportFailureReason =
  /** Neither WebCodecs (`avc1`) nor a `MediaRecorder` webm fallback is available in this environment. */
  | "unsupported"
  /** `signal` was aborted before or during the capture loop. */
  | "cancelled"
  /** `VideoEncoder`/`MediaRecorder` reported an error mid-capture. */
  | "encode-error"

export class PrevizExportError extends Error {
  readonly reason: ExportFailureReason

  constructor(reason: ExportFailureReason, message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = "PrevizExportError"
    this.reason = reason
  }
}
