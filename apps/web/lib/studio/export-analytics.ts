/**
 * Maps `@previz/previz-runtime/capture`'s `ExportFailureReason` (the
 * actual failure taxonomy `encodePreviz` produces) onto
 * `@previz/analytics`'s closed `ExportReasonCodeSchema` for
 * `export_failed` (F-PS-011).
 *
 * SCHEMA GAP (flagged per this task's instructions rather than worked
 * around silently): the two taxonomies don't line up.
 * `ExportFailureReason` is `"unsupported" | "cancelled" | "encode-error"`
 * (`packages/previz-runtime/src/capture/errors.ts`); `ExportReasonCode` is
 * `"render_failed" | "timeout" | "storage_failed" | "unknown"`
 * (`packages/analytics/src/events.ts`). Concretely:
 *   - `"cancelled"` is never mapped — a user-initiated cancel is not a
 *     failure (F-PS-008's export dialog already treats it as its own
 *     terminal state, not `failed`), and the schema itself has no
 *     `"cancelled"` reason code, confirming that reading.
 *   - `"encode-error"` (VideoEncoder/MediaRecorder reported an error
 *     mid-capture) maps to `"render_failed"` — the closest semantic match.
 *   - `"unsupported"` (no WebCodecs *and* no MediaRecorder webm fallback
 *     in this browser) has no matching category at all — it is not a
 *     render failure, a timeout, or a storage failure, it is a capability
 *     gap the schema doesn't model. It falls back to `"unknown"` here,
 *     which under-reports how often export fails specifically because of
 *     browser support rather than an in-flight encode error. Not fixable
 *     from `apps/web` alone: `ExportReasonCodeSchema` lives in
 *     `packages/analytics`, out of scope for this task.
 *   - `"timeout"`/`"storage_failed"` exist in the schema but nothing in
 *     this milestone's client-side-only encoder can currently produce
 *     them (there is no server-side render step, no storage write, in the
 *     export path today) — reserved for a future capture pipeline.
 */
import type { ExportFailureReason } from "@previz/previz-runtime/capture"
import type { ExportReasonCode } from "@previz/analytics"

export function toExportReasonCode(
  reason: ExportFailureReason | "unknown"
): ExportReasonCode {
  switch (reason) {
    case "encode-error":
      return "render_failed"
    case "unsupported":
    case "unknown":
    case "cancelled":
      return "unknown"
  }
}
