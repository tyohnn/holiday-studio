/**
 * Test fixture builders for `AnalyticsEvent`s. Every test builds its own
 * events here rather than depending on shared mutable state — mirrors
 * `packages/storage/tests/support/fixtures.ts`'s "each test builds its own
 * fixtures" convention.
 */

import type { AnalyticsEnvironment, AnalyticsEvent } from "../../src/events"

export function freshId(prefix: string): string {
  return `${prefix}-${globalThis.crypto.randomUUID()}`
}

export function freshSessionId(): string {
  return freshId("sess")
}

export function freshProjectId(): string {
  return globalThis.crypto.randomUUID()
}

export function freshEventId(): string {
  return globalThis.crypto.randomUUID()
}

/** A syntactically-plausible sha256 hex digest, for `share_viewed`/`share_revoked` fixtures. Not a real hash of anything — tests only need it to satisfy the shape. */
export function fakeShareIdHash(seed = "a"): string {
  return seed.repeat(64).slice(0, 64)
}

type EnvelopeOverrides = Partial<{
  event_id: string
  ps_sid: string
  project_id: string
  occurred_at: string
  environment: AnalyticsEnvironment
}>

function envelope(overrides?: EnvelopeOverrides) {
  return {
    event_id: overrides?.event_id ?? freshEventId(),
    ps_sid: overrides?.ps_sid ?? freshSessionId(),
    project_id: overrides?.project_id ?? freshProjectId(),
    occurred_at: overrides?.occurred_at ?? "2026-08-07T00:00:00.000Z",
    environment: overrides?.environment ?? ("production" as const),
  }
}

export function composeSubmitted(
  overrides?: EnvelopeOverrides & {
    properties?: Partial<{
      prompt_length: number
      duration_s: number
      mood_provided: boolean
    }>
  }
): Extract<AnalyticsEvent, { name: "compose_submitted" }> {
  return {
    ...envelope(overrides),
    name: "compose_submitted",
    properties: {
      prompt_length: overrides?.properties?.prompt_length ?? 42,
      duration_s: overrides?.properties?.duration_s ?? 8,
      mood_provided: overrides?.properties?.mood_provided ?? true,
    },
  }
}

export function sceneGenerationStarted(
  overrides?: EnvelopeOverrides & { properties?: Partial<{ attempt: 1 | 2 }> }
): Extract<AnalyticsEvent, { name: "scene_generation_started" }> {
  return {
    ...envelope(overrides),
    name: "scene_generation_started",
    properties: { attempt: overrides?.properties?.attempt ?? 1 },
  }
}

export function firstPreviewReady(
  overrides?: EnvelopeOverrides & {
    properties?: Partial<{
      elapsed_ms: number
      shot_count: number
      actor_count: number
      attempt: 1 | 2
    }>
  }
): Extract<AnalyticsEvent, { name: "first_preview_ready" }> {
  return {
    ...envelope(overrides),
    name: "first_preview_ready",
    properties: {
      elapsed_ms: overrides?.properties?.elapsed_ms ?? 45_000,
      shot_count: overrides?.properties?.shot_count ?? 2,
      actor_count: overrides?.properties?.actor_count ?? 2,
      attempt: overrides?.properties?.attempt ?? 1,
    },
  }
}

export function previewPlayed(
  overrides?: EnvelopeOverrides & {
    properties?: Partial<{ action: "play" | "restart" | "scrub"; shot_index: number }>
  }
): Extract<AnalyticsEvent, { name: "preview_played" }> {
  return {
    ...envelope(overrides),
    name: "preview_played",
    properties: {
      action: overrides?.properties?.action ?? "play",
      shot_index: overrides?.properties?.shot_index ?? 0,
    },
  }
}

export function revisionRequested(
  overrides?: EnvelopeOverrides & {
    properties?: Partial<{ request_length: number; prior_version_seq: number }>
  }
): Extract<AnalyticsEvent, { name: "revision_requested" }> {
  return {
    ...envelope(overrides),
    name: "revision_requested",
    properties: {
      request_length: overrides?.properties?.request_length ?? 12,
      prior_version_seq: overrides?.properties?.prior_version_seq ?? 1,
    },
  }
}

export function revisionSucceeded(
  overrides?: EnvelopeOverrides & {
    properties?: Partial<{
      revision_type: "camera" | "blocking" | "timing" | "mixed"
      changed_node_count: number
      elapsed_ms: number
      new_version_seq: number
    }>
  }
): Extract<AnalyticsEvent, { name: "revision_succeeded" }> {
  return {
    ...envelope(overrides),
    name: "revision_succeeded",
    properties: {
      revision_type: overrides?.properties?.revision_type ?? "camera",
      changed_node_count: overrides?.properties?.changed_node_count ?? 1,
      elapsed_ms: overrides?.properties?.elapsed_ms ?? 3_000,
      new_version_seq: overrides?.properties?.new_version_seq ?? 2,
    },
  }
}

export function revisionFailed(
  overrides?: EnvelopeOverrides & {
    properties?: Partial<{
      reason_code:
        | "structured_output_failed"
        | "validation_failed"
        | "unsupported_action"
        | "dangling_reference"
        | "ambiguous_revision"
        | "out_of_scope"
        | "timeout"
        | "unknown"
      elapsed_ms: number
      prior_version_seq: number
    }>
  }
): Extract<AnalyticsEvent, { name: "revision_failed" }> {
  return {
    ...envelope(overrides),
    name: "revision_failed",
    properties: {
      reason_code: overrides?.properties?.reason_code ?? "ambiguous_revision",
      elapsed_ms: overrides?.properties?.elapsed_ms ?? 2_000,
      prior_version_seq: overrides?.properties?.prior_version_seq ?? 1,
    },
  }
}

export function versionRestored(
  overrides?: EnvelopeOverrides & {
    properties?: Partial<{ restored_from_version_seq: number; new_version_seq: number }>
  }
): Extract<AnalyticsEvent, { name: "version_restored" }> {
  return {
    ...envelope(overrides),
    name: "version_restored",
    properties: {
      restored_from_version_seq: overrides?.properties?.restored_from_version_seq ?? 1,
      new_version_seq: overrides?.properties?.new_version_seq ?? 3,
    },
  }
}

export function exportStarted(
  overrides?: EnvelopeOverrides & { properties?: Partial<{ version_seq: number }> }
): Extract<AnalyticsEvent, { name: "export_started" }> {
  return {
    ...envelope(overrides),
    name: "export_started",
    properties: { version_seq: overrides?.properties?.version_seq ?? 1 },
  }
}

export function exportSucceeded(
  overrides?: EnvelopeOverrides & {
    properties?: Partial<{
      version_seq: number
      elapsed_ms: number
      file_size_bytes: number
      duration_s: number
    }>
  }
): Extract<AnalyticsEvent, { name: "export_succeeded" }> {
  return {
    ...envelope(overrides),
    name: "export_succeeded",
    properties: {
      version_seq: overrides?.properties?.version_seq ?? 1,
      elapsed_ms: overrides?.properties?.elapsed_ms ?? 5_000,
      file_size_bytes: overrides?.properties?.file_size_bytes ?? 1_000_000,
      duration_s: overrides?.properties?.duration_s ?? 8,
    },
  }
}

export function exportFailed(
  overrides?: EnvelopeOverrides & {
    properties?: Partial<{
      version_seq: number
      elapsed_ms: number
      reason_code: "render_failed" | "timeout" | "storage_failed" | "unknown"
    }>
  }
): Extract<AnalyticsEvent, { name: "export_failed" }> {
  return {
    ...envelope(overrides),
    name: "export_failed",
    properties: {
      version_seq: overrides?.properties?.version_seq ?? 1,
      elapsed_ms: overrides?.properties?.elapsed_ms ?? 5_000,
      reason_code: overrides?.properties?.reason_code ?? "render_failed",
    },
  }
}

export function shareCreated(
  overrides?: EnvelopeOverrides & { properties?: Partial<{ version_seq: number }> }
): Extract<AnalyticsEvent, { name: "share_created" }> {
  return {
    ...envelope(overrides),
    name: "share_created",
    properties: { version_seq: overrides?.properties?.version_seq ?? 1 },
  }
}

export function shareViewed(
  overrides?: EnvelopeOverrides & { properties?: Partial<{ share_id_hash: string }> }
): Extract<AnalyticsEvent, { name: "share_viewed" }> {
  return {
    ...envelope(overrides),
    name: "share_viewed",
    properties: {
      share_id_hash: overrides?.properties?.share_id_hash ?? fakeShareIdHash(),
    },
  }
}

export function shareRevoked(
  overrides?: EnvelopeOverrides & { properties?: Partial<{ share_id_hash: string }> }
): Extract<AnalyticsEvent, { name: "share_revoked" }> {
  return {
    ...envelope(overrides),
    name: "share_revoked",
    properties: {
      share_id_hash: overrides?.properties?.share_id_hash ?? fakeShareIdHash(),
    },
  }
}
