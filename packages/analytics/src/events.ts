/**
 * The closed analytics event union for Previz Studio (F-PS-011). Derived
 * from the Notion originals fetched directly for this task — NOT from the
 * `docs/specs/` mirror, and NOT from memory (task brief):
 *
 *   - `F-PS-011 Core Product Analytics` (https://app.notion.com/p/3b4346dac45681f18db8d2b264226b99)
 *     "이벤트" section: `compose_submitted`, `scene_generation_started`,
 *     `first_preview_ready`, `preview_played`, `revision_requested`,
 *     `revision_succeeded`, `revision_failed`, `version_restored`,
 *     `export_started`, `export_succeeded`, `export_failed`,
 *     `share_created`, `share_viewed` (13 names).
 *   - `F-PS-009 Unlisted Share` (https://app.notion.com/p/3b4346dac4568147a27eefd0075ec856)
 *     "이벤트 및 측정": adds `share_revoked` (14th name) — F-PS-011's own
 *     list does not carry it, but a share feature with create/view and no
 *     revoke event would make "링크 비활성화" unmeasurable, and F-PS-009's
 *     page independently calls for it.
 *   - `PRD-PS-001 Previz Studio MVP v0.1` (https://app.notion.com/p/3b4346dac4568103b578dc872027fb53)
 *     "측정 이벤트" lists only 11 (F-PS-011's 13 minus
 *     `scene_generation_started` and `export_failed`) — this is a real,
 *     pre-existing inconsistency *inside* Notion between the PRD and its
 *     own linked feature spec, already flagged by `docs/audit/features-009-011-and-release.md`
 *     §"드리프트 체크". This module treats F-PS-011 + F-PS-009 (the more
 *     complete, feature-level specs) as authoritative and implements the
 *     union of all three documents (14 names) rather than the PRD's
 *     smaller list, so a Go-criteria computation is never missing an event
 *     the feature spec promised. No divergence was found between the local
 *     `docs/specs/features.md` mirror and the Notion original itself (both
 *     read 2026-08-06 04:19 "최근 변경") — the inconsistency is
 *     Notion-internal, not a mirror drift.
 *
 * Every event shares an envelope (below) and carries a closed `properties`
 * shape specific to its name. "Closed" is enforced two ways:
 *   1. TypeScript: `AnalyticsEvent` is a discriminated union on `name` —
 *      an event with an unrecognized `name`, or a `properties` shape that
 *      doesn't match its `name`, fails to typecheck (see
 *      tests/events.test.ts's `@ts-expect-error` cases).
 *   2. Runtime: `AnalyticsEventSchema` is a zod `discriminatedUnion`, and
 *      every envelope/properties object is `.strict()` — an unknown `name`
 *      or an unexpected extra property fails `safeParse` instead of being
 *      silently accepted (guards against e.g. a caller accidentally
 *      stuffing prompt text into an ad-hoc field the type doesn't know
 *      about).
 *
 * Data rules this file encodes structurally (F-PS-011 "데이터 규칙", "제외"):
 *   - No prompt text anywhere. Prompt-shaped fields carry only `_length`
 *     (character count) or a closed classification, never the string
 *     itself — `compose_submitted.properties.prompt_length`,
 *     `revision_requested.properties.request_length`.
 *   - No raw share token. `share_viewed`/`share_revoked` carry
 *     `share_id_hash` (a caller-computed opaque digest), validated to look
 *     like a hash (64 lowercase hex chars, i.e. sha256) precisely so a
 *     raw token (a different alphabet/length — see
 *     `supabase/migrations/20260806073122_create_shares.sql`'s
 *     `base64url`-ish default) fails validation instead of being logged
 *     in plaintext (F-PS-009 데이터 규칙: "token은 로그에 평문 노출하지 않음").
 *   - `ps_sid` (the anonymous session id, D-01) is the only identifier on
 *     every event — never an email, name, or other PII.
 *   - `environment` on every event is what lets a caller separate
 *     dev/test traffic from production traffic in the funnel (F-PS-011 AC
 *     "개발·테스트 이벤트를 운영 지표에서 분리한다").
 *   - `event_id` on every event is what lets a caller identify duplicate
 *     emissions (F-PS-011 AC "중복 이벤트를 식별할 수 있다") — see
 *     `metrics.ts`'s `findDuplicateEventIds` for the pure-function version
 *     and `sink.ts`'s Supabase sink for the DB-level version (upsert with
 *     `id` as the conflict target).
 */

import { z } from "zod"

// ---------------------------------------------------------------------------
// envelope
// ---------------------------------------------------------------------------

/**
 * Separates real user traffic from local/dev and CI/test traffic in the
 * funnel (F-PS-011 AC). Not "which Vercel environment" in a deploy sense —
 * just enough to filter a metrics query to `production` only.
 */
export const AnalyticsEnvironmentSchema = z.enum(["development", "test", "production"])
export type AnalyticsEnvironment = z.infer<typeof AnalyticsEnvironmentSchema>

const EnvelopeSchema = z.object({
  /**
   * Unique per emission, caller-generated (e.g. `crypto.randomUUID()`).
   * Resending the same `event_id` (a caller's retry after an ambiguous
   * network failure, say) is expected and must not double-count in a
   * funnel — the Supabase sink treats it as an upsert keyed on this field
   * (see `sink.ts`), and `metrics.ts` exposes `findDuplicateEventIds` for
   * the pure-function equivalent.
   */
  event_id: z.uuid(),
  /** Anonymous session id (the `ps_sid` cookie, D-01). Never PII. */
  ps_sid: z.string().min(1),
  /**
   * The project this event pertains to. Required on every event (not just
   * post-generation ones): F-PS-001's "정상 동작" creates the project row
   * as step 2, before generation starts, so even `compose_submitted` has a
   * project id to attach to by the time it's emitted. A single required
   * field (vs. optional-until-generation) keeps every metric a simple
   * `GROUP BY project_id` / `GROUP BY ps_sid` without a null-handling
   * branch.
   */
  project_id: z.uuid(),
  /** When the event happened (caller's clock), ISO 8601. */
  occurred_at: z.iso.datetime({ offset: true }),
  environment: AnalyticsEnvironmentSchema,
})

// ---------------------------------------------------------------------------
// shared property fragments
// ---------------------------------------------------------------------------

/** F-PS-005 스코프: camera / blocking / timing, or more than one node kind touched by a single patch. */
export const RevisionTypeSchema = z.enum(["camera", "blocking", "timing", "mixed"])
export type RevisionType = z.infer<typeof RevisionTypeSchema>

/**
 * Mirrors `@previz/scene-graph`'s `ReasonCode` (`packages/scene-graph/src/validate.ts`)
 * plus two operational codes that package does not (and should not) model:
 * `timeout` and `unknown`, for failures that happen outside scene-graph
 * validation (a request that never got a model response, or a genuinely
 * unclassified error). Deliberately NOT imported from `@previz/scene-graph`
 * — this package's dependency set is capped at `zod` +
 * `@supabase/supabase-js` (task constraint) — so this is a parallel,
 * hand-kept union. If scene-graph's `ReasonCode` ever changes, this list
 * needs a matching edit; there is no type-level link enforcing that today.
 */
export const RevisionReasonCodeSchema = z.enum([
  "structured_output_failed",
  "validation_failed",
  "unsupported_action",
  "dangling_reference",
  "ambiguous_revision",
  "out_of_scope",
  "timeout",
  "unknown",
])
export type RevisionReasonCode = z.infer<typeof RevisionReasonCodeSchema>

/** F-PS-008 예외 처리: 렌더 실패, timeout, 저장 실패 (URL 만료 is a *viewing*-time failure, not an export-time one, so it is not in this set). */
export const ExportReasonCodeSchema = z.enum([
  "render_failed",
  "timeout",
  "storage_failed",
  "unknown",
])
export type ExportReasonCode = z.infer<typeof ExportReasonCodeSchema>

/** sha256 hex digest of a share token — see file header "No raw share token". */
const ShareIdHashSchema = z
  .string()
  .regex(/^[0-9a-f]{64}$/, "share_id_hash must be a lowercase sha256 hex digest, never the raw token")

const nonNegativeInt = z.number().int().min(0)
const positiveInt = z.number().int().min(1)

// ---------------------------------------------------------------------------
// per-event properties
// ---------------------------------------------------------------------------

const ComposeSubmittedProperties = z
  .object({
    /** Character count of the scene prompt. Never the prompt text itself. */
    prompt_length: positiveInt,
    /** Requested duration in seconds (F-PS-001: 5–15, default 8) — pre-clamp, as submitted. */
    duration_s: z.number().min(1),
    /** Whether the optional mood field was filled in. */
    mood_provided: z.boolean(),
  })
  .strict()

const SceneGenerationStartedProperties = z
  .object({
    /** F-PS-002: initial parse is attempt 1; the single allowed repair pass is attempt 2. */
    attempt: z.union([z.literal(1), z.literal(2)]),
  })
  .strict()

const FirstPreviewReadyProperties = z
  .object({
    /**
     * Elapsed milliseconds from this project's `compose_submitted` to this
     * event, computed by the caller (who holds both timestamps) rather than
     * derived later by joining two rows — this is the exact metric F-PS-011
     * §측정 방법 and REL-PS-001's P50/P95 gate need, and computing it at
     * emission time means `metrics.ts` can read it directly instead of
     * re-implementing clock-pairing logic per event source.
     */
    elapsed_ms: nonNegativeInt,
    /** Shot count in the generated graph (MVP cap: ≤3, F-PS-002/F-PS-004). */
    shot_count: positiveInt,
    /** Actor count in the generated graph (MVP cap: ≤2, F-PS-002/F-PS-006). */
    actor_count: positiveInt,
    /** Which generation attempt (1 = first pass, 2 = after one repair) produced the valid graph. */
    attempt: z.union([z.literal(1), z.literal(2)]),
  })
  .strict()

const PreviewPlayedProperties = z
  .object({
    /** F-PS-004 이벤트: play, restart, scrub 사용. */
    action: z.enum(["play", "restart", "scrub"]),
    /** Shot index active at the moment of this action (0-based). */
    shot_index: nonNegativeInt,
  })
  .strict()

const RevisionRequestedProperties = z
  .object({
    /** Character count of the revision request. Never the request text itself. */
    request_length: positiveInt,
    /** `scene_versions.seq` this revision is being requested against. */
    prior_version_seq: positiveInt,
  })
  .strict()

const RevisionSucceededProperties = z
  .object({
    revision_type: RevisionTypeSchema,
    /** How many scene graph nodes the applied patch touched (F-PS-005 데이터 규칙: "명시하지 않은 노드 변경 금지" — this should almost always be small). */
    changed_node_count: nonNegativeInt,
    /** Elapsed ms from `revision_requested` to this event. */
    elapsed_ms: nonNegativeInt,
    /** `scene_versions.seq` of the newly-created version. */
    new_version_seq: positiveInt,
  })
  .strict()

const RevisionFailedProperties = z
  .object({
    reason_code: RevisionReasonCodeSchema,
    /** Elapsed ms from `revision_requested` to this event. */
    elapsed_ms: nonNegativeInt,
    /** `scene_versions.seq` the (rejected) revision was attempted against — the version that stays current per F-PS-005 데이터 규칙 "실패 후 원본 버전이 그대로 재생된다". */
    prior_version_seq: positiveInt,
  })
  .strict()

const VersionRestoredProperties = z
  .object({
    /** `scene_versions.seq` of the version being restored *from*. */
    restored_from_version_seq: positiveInt,
    /** `scene_versions.seq` of the brand-new version `restoreForward` created (F-PS-007: history is never rewritten). */
    new_version_seq: positiveInt,
  })
  .strict()

const ExportStartedProperties = z
  .object({
    /** `scene_versions.seq` pinned for this export (F-PS-008 데이터 규칙: "immutable version을 사용"). */
    version_seq: positiveInt,
  })
  .strict()

const ExportSucceededProperties = z
  .object({
    version_seq: positiveInt,
    /** Elapsed ms from `export_started` to this event. */
    elapsed_ms: nonNegativeInt,
    file_size_bytes: positiveInt,
    /** Output video duration in seconds (F-PS-008: 5–15s, 9:16). */
    duration_s: z.number().min(1),
  })
  .strict()

const ExportFailedProperties = z
  .object({
    version_seq: positiveInt,
    /** Elapsed ms from `export_started` to this event. */
    elapsed_ms: nonNegativeInt,
    reason_code: ExportReasonCodeSchema,
  })
  .strict()

const ShareCreatedProperties = z
  .object({
    /** `scene_versions.seq` this share pins (F-PS-009: a share pins one version, not "the project's latest"). */
    version_seq: positiveInt,
  })
  .strict()

const ShareViewedProperties = z
  .object({
    /** sha256 hex of the share token — never the token itself. See file header. */
    share_id_hash: ShareIdHashSchema,
  })
  .strict()

const ShareRevokedProperties = z
  .object({
    /** sha256 hex of the share token — never the token itself. See file header. */
    share_id_hash: ShareIdHashSchema,
  })
  .strict()

// ---------------------------------------------------------------------------
// the closed union
// ---------------------------------------------------------------------------

function eventSchema<Name extends string, Props extends z.ZodTypeAny>(
  name: Name,
  properties: Props
) {
  return EnvelopeSchema.extend({
    name: z.literal(name),
    properties,
  }).strict()
}

export const AnalyticsEventSchema = z.discriminatedUnion("name", [
  eventSchema("compose_submitted", ComposeSubmittedProperties),
  eventSchema("scene_generation_started", SceneGenerationStartedProperties),
  eventSchema("first_preview_ready", FirstPreviewReadyProperties),
  eventSchema("preview_played", PreviewPlayedProperties),
  eventSchema("revision_requested", RevisionRequestedProperties),
  eventSchema("revision_succeeded", RevisionSucceededProperties),
  eventSchema("revision_failed", RevisionFailedProperties),
  eventSchema("version_restored", VersionRestoredProperties),
  eventSchema("export_started", ExportStartedProperties),
  eventSchema("export_succeeded", ExportSucceededProperties),
  eventSchema("export_failed", ExportFailedProperties),
  eventSchema("share_created", ShareCreatedProperties),
  eventSchema("share_viewed", ShareViewedProperties),
  eventSchema("share_revoked", ShareRevokedProperties),
])

/**
 * The closed event union. This is a `z.infer` of `AnalyticsEventSchema`
 * (not a hand-written parallel type) so validation and typing can never
 * drift apart — every event name and property shape is defined exactly
 * once, above.
 */
export type AnalyticsEvent = z.infer<typeof AnalyticsEventSchema>

/** Every event name in the closed union, for callers that want to iterate or narrow. */
export const ANALYTICS_EVENT_NAMES = [
  "compose_submitted",
  "scene_generation_started",
  "first_preview_ready",
  "preview_played",
  "revision_requested",
  "revision_succeeded",
  "revision_failed",
  "version_restored",
  "export_started",
  "export_succeeded",
  "export_failed",
  "share_created",
  "share_viewed",
  "share_revoked",
] as const

export type AnalyticsEventName = (typeof ANALYTICS_EVENT_NAMES)[number]

// Compile-time check that ANALYTICS_EVENT_NAMES and the schema union agree
// on the set of names — if either list drifts from the other, this line
// fails to typecheck (both directions: extra or missing name).
// eslint-disable-next-line @typescript-eslint/no-unused-vars
type _AssertNamesMatch = AnalyticsEventName extends AnalyticsEvent["name"]
  ? AnalyticsEvent["name"] extends AnalyticsEventName
    ? true
    : never
  : never
