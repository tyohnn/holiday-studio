/**
 * The release-gate numbers `REL-PS-001` and `PRD-PS-001` ask for, computed
 * as pure functions over an array of already-validated `AnalyticsEvent`s.
 * Pure/synchronous on purpose (task brief: "so they are testable without a
 * DB") — a caller fetches events from `analytics_events` (or anywhere
 * else; these functions don't know or care) and passes the array in.
 *
 * Metric -> source, from `PRD-PS-001`'s "성공 지표" table and
 * `REL-PS-001`'s "출시 조건"/"Go 기준":
 *
 *   | 지표                          | 목표      | 측정 방법                          | function                        |
 *   | ----------------------------- | --------- | ----------------------------------- | -------------------------------- |
 *   | 첫 preview 시간 P50/P95       | ≤90s/180s | compose 제출부터 ready 이벤트       | `firstPreviewLatency`            |
 *   | Prompt-to-preview 성공률      | ≥80%      | 생성 시작 대비 첫 재생              | `promptToPreviewSuccessRate`     |
 *   | Revision 성공률               | ≥80%      | 수정 요청 대비 patch 성공           | `revisionSuccessRate`            |
 *   | 수정 2회 이상 비율            | ≥50%      | 생성 사용자 cohort                  | `multiRevisionShare`             |
 *   | Export 또는 Share 전환        | ≥40%      | 첫 preview 사용자 cohort            | `exportOrShareConversionRate`    |
 *
 * Plus two more F-PS-011 acceptance criteria that aren't a single number:
 *   - "생성·수정 실패 단계를 reason code로 분류한다" -> `reasonCodeBreakdown`
 *   - "중복 이벤트를 식별할 수 있다" -> `findDuplicateEventIds`
 */

import type { AnalyticsEnvironment, AnalyticsEvent, AnalyticsEventName } from "./events"

/** `null` when there is no data to compute a rate/percentile from — never `NaN` or `0` standing in for "unmeasured", so a caller can't mistake "no data" for "0%". */
export type Rate = {
  rate: number | null
  numerator: number
  denominator: number
}

export type Percentiles = {
  p50: number | null
  p95: number | null
  sampleSize: number
}

// ---------------------------------------------------------------------------
// shared helpers
// ---------------------------------------------------------------------------

function eventsNamed<Name extends AnalyticsEventName>(
  events: readonly AnalyticsEvent[],
  name: Name
): Extract<AnalyticsEvent, { name: Name }>[] {
  return events.filter(
    (event): event is Extract<AnalyticsEvent, { name: Name }> => event.name === name
  )
}

function distinctProjectIds(events: readonly AnalyticsEvent[]): Set<string> {
  return new Set(events.map((event) => event.project_id))
}

function rate(numerator: number, denominator: number): Rate {
  return {
    rate: denominator === 0 ? null : numerator / denominator,
    numerator,
    denominator,
  }
}

/**
 * Nearest-rank percentile over an ascending-sorted array: `rank = ceil(p/100 * n)`,
 * 1-indexed and clamped to `[1, n]`. Deterministic and dependency-free —
 * chosen over interpolation methods specifically so hand-computed test
 * fixtures have one unambiguous expected answer (task brief: "known
 * answers"). `values` must be non-empty; callers here always guard that
 * (see `firstPreviewLatency`).
 */
export function percentile(sortedAscending: readonly number[], p: number): number {
  if (sortedAscending.length === 0) {
    throw new Error("percentile: sortedAscending must not be empty")
  }
  const rank = Math.ceil((p / 100) * sortedAscending.length)
  const index = Math.min(Math.max(rank - 1, 0), sortedAscending.length - 1)
  const value = sortedAscending[index]
  if (value === undefined) {
    // Unreachable given the clamp above; satisfies noUncheckedIndexedAccess.
    throw new Error("percentile: index out of range")
  }
  return value
}

// ---------------------------------------------------------------------------
// 첫 preview 시간 P50 / P95
// ---------------------------------------------------------------------------

/**
 * `first_preview_ready.properties.elapsed_ms` P50/P95 across every sample
 * in `events` (REL-PS-001 출시 조건: "첫 preview P50 90초 이하, P95 180초
 * 이하이다"). `elapsed_ms` is computed by the emitter at track-time (see
 * `events.ts`), so this function does no clock-pairing itself — it only
 * aggregates a number that's already on the event.
 */
export function firstPreviewLatency(events: readonly AnalyticsEvent[]): Percentiles {
  const values = eventsNamed(events, "first_preview_ready")
    .map((event) => event.properties.elapsed_ms)
    .sort((a, b) => a - b)

  if (values.length === 0) {
    return { p50: null, p95: null, sampleSize: 0 }
  }
  return {
    p50: percentile(values, 50),
    p95: percentile(values, 95),
    sampleSize: values.length,
  }
}

// ---------------------------------------------------------------------------
// Prompt-to-preview 성공률
// ---------------------------------------------------------------------------

/**
 * "생성 시작 대비 첫 재생": of the projects that started generation
 * (`scene_generation_started`), what share ever reached
 * `first_preview_ready`. Counted per distinct `project_id` (not per event)
 * so a repair-pass retry — two `scene_generation_started` events for one
 * project, per F-PS-002 — doesn't inflate the denominator.
 */
export function promptToPreviewSuccessRate(events: readonly AnalyticsEvent[]): Rate {
  const started = distinctProjectIds(eventsNamed(events, "scene_generation_started"))
  const ready = distinctProjectIds(eventsNamed(events, "first_preview_ready"))

  let numerator = 0
  for (const projectId of started) {
    if (ready.has(projectId)) numerator += 1
  }
  return rate(numerator, started.size)
}

// ---------------------------------------------------------------------------
// Revision 성공률
// ---------------------------------------------------------------------------

/**
 * "수정 요청 대비 patch 성공": `revision_succeeded` count over
 * `revision_requested` count. Counted by raw event count, not distinct
 * project — F-PS-005's contract is one terminal event
 * (`revision_succeeded` or `revision_failed`) per `revision_requested`, so
 * this is a 1:1 request-outcome rate, matching REL-PS-001's "revision
 * 성공률 80% 이상" gate directly (it is about requests, not users).
 */
export function revisionSuccessRate(events: readonly AnalyticsEvent[]): Rate {
  const requested = eventsNamed(events, "revision_requested").length
  const succeeded = eventsNamed(events, "revision_succeeded").length
  return rate(succeeded, requested)
}

// ---------------------------------------------------------------------------
// 수정 2회 이상 비율
// ---------------------------------------------------------------------------

/**
 * Go 기준: "생성 사용자 50% 이상이 수정 2회 수행". "생성 사용자" (the
 * cohort) is every project that reached `first_preview_ready`; the
 * numerator is the subset of that cohort with 2 or more
 * `revision_succeeded` events. A project with 2 *requests* but only 1
 * *success* does not count — the Go criterion is about accomplished
 * revisions, not attempts.
 */
export function multiRevisionShare(events: readonly AnalyticsEvent[]): Rate {
  const cohort = distinctProjectIds(eventsNamed(events, "first_preview_ready"))

  const successesByProject = new Map<string, number>()
  for (const event of eventsNamed(events, "revision_succeeded")) {
    successesByProject.set(
      event.project_id,
      (successesByProject.get(event.project_id) ?? 0) + 1
    )
  }

  let numerator = 0
  for (const projectId of cohort) {
    if ((successesByProject.get(projectId) ?? 0) >= 2) numerator += 1
  }
  return rate(numerator, cohort.size)
}

// ---------------------------------------------------------------------------
// Export 또는 Share 전환
// ---------------------------------------------------------------------------

/**
 * Go 기준: "생성 사용자 40% 이상이 export 또는 share 실행". Cohort is the
 * same "첫 preview 사용자" as `multiRevisionShare`. "실행" (performed the
 * action) is `export_succeeded` OR `share_created` — `export_started`
 * alone doesn't count (an attempt isn't a conversion) and `share_viewed`
 * is a *visitor's* action, not the creator's, so it's excluded here too.
 */
export function exportOrShareConversionRate(events: readonly AnalyticsEvent[]): Rate {
  const cohort = distinctProjectIds(eventsNamed(events, "first_preview_ready"))
  const exported = distinctProjectIds(eventsNamed(events, "export_succeeded"))
  const shared = distinctProjectIds(eventsNamed(events, "share_created"))

  let numerator = 0
  for (const projectId of cohort) {
    if (exported.has(projectId) || shared.has(projectId)) numerator += 1
  }
  return rate(numerator, cohort.size)
}

// ---------------------------------------------------------------------------
// 실패 reason code 분류 (F-PS-011 AC)
// ---------------------------------------------------------------------------

export type FailureEventName = "revision_failed" | "export_failed"

/**
 * Counts by `reason_code` for a failure event kind — the AC "생성·수정
 * 실패 단계를 reason code로 분류한다". Returns a plain count map (not a
 * `Rate`); a caller who wants a share can divide by the map's value sum or
 * by a separately-computed denominator (e.g. total requests) depending on
 * what question they're asking.
 */
export function reasonCodeBreakdown(
  events: readonly AnalyticsEvent[],
  eventName: FailureEventName
): Record<string, number> {
  const breakdown: Record<string, number> = {}
  for (const event of events) {
    if (event.name !== eventName) continue
    const code = event.properties.reason_code
    breakdown[code] = (breakdown[code] ?? 0) + 1
  }
  return breakdown
}

// ---------------------------------------------------------------------------
// 개발·테스트 이벤트 분리 (F-PS-011 AC)
// ---------------------------------------------------------------------------

/**
 * Keeps only events matching `environment` — the pure-function half of
 * "개발·테스트 이벤트를 운영 지표에서 분리한다" (F-PS-011 AC). Every
 * metric function above takes whatever event array it's given at face
 * value; a caller computing a *production* number filters with this first
 * (`filterByEnvironment(events, "production")`) rather than each metric
 * function re-implementing the same filter.
 */
export function filterByEnvironment(
  events: readonly AnalyticsEvent[],
  environment: AnalyticsEnvironment
): AnalyticsEvent[] {
  return events.filter((event) => event.environment === environment)
}

// ---------------------------------------------------------------------------
// 중복 이벤트 식별 (F-PS-011 AC)
// ---------------------------------------------------------------------------

/**
 * Returns every `event_id` that appears more than once in `events` — the
 * pure-function half of "중복 이벤트를 식별할 수 있다" (the DB-level half
 * is the Supabase sink's upsert-on-`id`, see `sink.ts`). A duplicate here
 * is expected to be rare and benign (a retried `track()` call with the
 * same `event_id`), but a metrics consumer that forgot to dedupe before
 * counting would silently inflate every rate above — this makes that
 * failure mode detectable instead of silent.
 */
export function findDuplicateEventIds(events: readonly AnalyticsEvent[]): string[] {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  for (const event of events) {
    if (seen.has(event.event_id)) {
      duplicates.add(event.event_id)
    } else {
      seen.add(event.event_id)
    }
  }
  return [...duplicates]
}
