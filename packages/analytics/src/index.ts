/**
 * `@previz/analytics` — the closed event contract, sink interface, and
 * release-gate metric functions for Previz Studio (F-PS-011). See
 * `events.ts` for where the event list came from and the data rules it
 * encodes, `sink.ts` for `track()` and the swallow-never-throw contract,
 * and `metrics.ts` for the REL-PS-001/PRD-PS-001 numbers.
 *
 * Importing `createSupabaseAnalyticsSink`/`createSupabaseServiceClient`/
 * `loadAnalyticsConfigFromEnv` pulls in `server-only-guard.ts` transitively
 * — never import this package's client-facing exports
 * (`track`, `noopAnalyticsSink`, `createInMemoryAnalyticsSink`, the event
 * types) alongside those into client-side code; keep the Supabase-backed
 * pieces to server-only call sites (route handlers, server actions).
 */

export {
  AnalyticsEventSchema,
  AnalyticsEnvironmentSchema,
  RevisionTypeSchema,
  RevisionReasonCodeSchema,
  ExportReasonCodeSchema,
  ANALYTICS_EVENT_NAMES,
} from "./events"
export type {
  AnalyticsEvent,
  AnalyticsEventName,
  AnalyticsEnvironment,
  RevisionType,
  RevisionReasonCode,
  ExportReasonCode,
} from "./events"

export {
  noopAnalyticsSink,
  createInMemoryAnalyticsSink,
  createSupabaseAnalyticsSink,
  track,
} from "./sink"
export type {
  AnalyticsSink,
  AnalyticsSinkResult,
  AnalyticsTrackFailure,
  TrackOptions,
  InMemoryAnalyticsSink,
} from "./sink"

export { loadAnalyticsConfigFromEnv } from "./config"
export type { AnalyticsConfig } from "./config"

export { createSupabaseServiceClient } from "./client"

export {
  percentile,
  firstPreviewLatency,
  promptToPreviewSuccessRate,
  revisionSuccessRate,
  multiRevisionShare,
  exportOrShareConversionRate,
  reasonCodeBreakdown,
  filterByEnvironment,
  findDuplicateEventIds,
} from "./metrics"
export type { Rate, Percentiles, FailureEventName } from "./metrics"
