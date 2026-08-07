"use server"

/**
 * F-PS-011 bridge for the two Studio events that originate in the browser
 * (`docs/audit/00-summary.md` §G-1's task brief: "for events that
 * originate in the browser ... route them through a Server Action or
 * route handler rather than importing the sink client-side"):
 *
 *   - `preview_played` — the Shot Timeline's play/restart/scrub handlers
 *     (`components/studio/studio-shell.tsx`'s `StudioReady`).
 *   - `export_started`/`export_succeeded`/`export_failed` — the guide
 *     video export flow (`components/studio/export-dialog.tsx`), which
 *     runs entirely client-side (WebCodecs/`MediaRecorder`).
 *
 * Every function here re-derives `ps_sid` via `requireSessionId()` rather
 * than trusting a value the client could pass in — same posture every
 * other Server Action in this app takes. `projectId`/`versionId` are
 * fixture-safe: fixture demo scenes pass a slug (not a UUID) as
 * `projectId` and always have `versionId: null`, so
 * `AnalyticsEventSchema`'s `.strict()`/`z.uuid()` validation rejects a
 * fixture-sourced event inside `trackEvent` (swallowed there, never
 * thrown) — the explicit `versionId === null` guards below just avoid
 * paying for a `listVersions` round-trip we already know will go nowhere.
 */

import { createProjectStoreFromEnv } from "@previz/storage"
import type { ExportReasonCode } from "@previz/analytics"
import { requireSessionId } from "@/lib/session"
import { trackEvent } from "@/lib/analytics/track"
import { findVersionSeq } from "@/lib/studio/version-lookup"

export async function trackPreviewPlayedAction(
  projectId: string,
  action: "play" | "restart" | "scrub",
  shotIndex: number
): Promise<void> {
  const ownerSessionId = await requireSessionId()
  await trackEvent({
    name: "preview_played",
    ps_sid: ownerSessionId,
    project_id: projectId,
    properties: { action, shot_index: shotIndex },
  }).catch(() => {})
}

export async function trackExportStartedAction(
  projectId: string,
  versionId: string | null
): Promise<void> {
  if (!versionId) return
  const ownerSessionId = await requireSessionId()
  const store = createProjectStoreFromEnv()
  const versionSeq = await findVersionSeq(store, projectId, ownerSessionId, versionId)
  if (versionSeq === null) return

  await trackEvent({
    name: "export_started",
    ps_sid: ownerSessionId,
    project_id: projectId,
    properties: { version_seq: versionSeq },
  }).catch(() => {})
}

export async function trackExportSucceededAction(
  projectId: string,
  versionId: string | null,
  elapsedMs: number,
  fileSizeBytes: number,
  durationS: number
): Promise<void> {
  if (!versionId) return
  const ownerSessionId = await requireSessionId()
  const store = createProjectStoreFromEnv()
  const versionSeq = await findVersionSeq(store, projectId, ownerSessionId, versionId)
  if (versionSeq === null) return

  await trackEvent({
    name: "export_succeeded",
    ps_sid: ownerSessionId,
    project_id: projectId,
    properties: {
      version_seq: versionSeq,
      elapsed_ms: elapsedMs,
      file_size_bytes: fileSizeBytes,
      duration_s: durationS,
    },
  }).catch(() => {})
}

export async function trackExportFailedAction(
  projectId: string,
  versionId: string | null,
  elapsedMs: number,
  reasonCode: ExportReasonCode
): Promise<void> {
  if (!versionId) return
  const ownerSessionId = await requireSessionId()
  const store = createProjectStoreFromEnv()
  const versionSeq = await findVersionSeq(store, projectId, ownerSessionId, versionId)
  if (versionSeq === null) return

  await trackEvent({
    name: "export_failed",
    ps_sid: ownerSessionId,
    project_id: projectId,
    properties: { version_seq: versionSeq, elapsed_ms: elapsedMs, reason_code: reasonCode },
  }).catch(() => {})
}
