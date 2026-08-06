/**
 * `AnalyticsSink` is the write side of this package: something `track()`
 * hands a validated `AnalyticsEvent` to. Three implementations ship here —
 * `noopAnalyticsSink` (discards everything, the safe default before a
 * caller wires a real one), `createInMemoryAnalyticsSink` (records events
 * in an array, for tests), and `createSupabaseAnalyticsSink` (the real
 * server-side sink, `client.ts`'s service-role client writing to
 * `analytics_events`).
 *
 * The one rule every sink and `track()` itself must follow: analytics
 * failing must never break the user action it's attached to (task brief:
 * "Never throw into the caller"). `track()` is the single place that
 * enforces this — see its docstring below.
 */

import type { SupabaseClient } from "@supabase/supabase-js"

import { AnalyticsEventSchema, type AnalyticsEvent } from "./events"

export type AnalyticsSinkResult = { ok: true } | { ok: false; error: string }

export interface AnalyticsSink {
  send(event: AnalyticsEvent): Promise<AnalyticsSinkResult>
}

// ---------------------------------------------------------------------------
// no-op sink
// ---------------------------------------------------------------------------

/**
 * Discards every event, always reporting success. Safe to import anywhere
 * (client or server) — touches no Supabase client, so it does not pull in
 * `server-only-guard.ts`. Useful as the default sink before a caller
 * decides whether/where to actually report events, or in environments
 * (e.g. a share viewer that hasn't opted into telemetry) that want the
 * `track()` call sites to exist without doing anything yet.
 */
export const noopAnalyticsSink: AnalyticsSink = {
  async send(): Promise<AnalyticsSinkResult> {
    return { ok: true }
  },
}

// ---------------------------------------------------------------------------
// in-memory sink (tests)
// ---------------------------------------------------------------------------

export type InMemoryAnalyticsSink = AnalyticsSink & {
  /** Every event this sink has accepted, in call order. */
  readonly events: readonly AnalyticsEvent[]
  /** Clears recorded events without discarding the sink instance. */
  reset(): void
}

/**
 * Records accepted events in-memory instead of sending them anywhere.
 * Meant for tests: assert on `.events` after driving code that calls
 * `track()` against this sink, instead of standing up a real Supabase
 * connection. Never fails `send()` on its own — pass `failing: true` to
 * simulate a sink that raises, for `track()`'s swallow-and-report tests.
 */
export function createInMemoryAnalyticsSink(options?: {
  failing?: boolean
}): InMemoryAnalyticsSink {
  const events: AnalyticsEvent[] = []
  return {
    events,
    reset() {
      events.length = 0
    },
    async send(event): Promise<AnalyticsSinkResult> {
      if (options?.failing) {
        throw new Error("createInMemoryAnalyticsSink: simulated sink failure")
      }
      events.push(event)
      return { ok: true }
    },
  }
}

// ---------------------------------------------------------------------------
// Supabase sink (server-only)
// ---------------------------------------------------------------------------

/** Postgres unique_violation — see the upsert comment below for why this is treated as success, not failure. */
const POSTGRES_UNIQUE_VIOLATION = "23505"

/**
 * The real sink: writes one row per event to `public.analytics_events`
 * using the service-role client (`client.ts`). This module does not import
 * `server-only-guard.ts` directly, but `client.ts` does — constructing the
 * `SupabaseClient` this function is given already goes through that guard,
 * so a browser bundle that tried to build one would already have thrown
 * before reaching here.
 *
 * Uses `upsert(..., { onConflict: "id", ignoreDuplicates: true })` keyed on
 * `event_id` rather than a plain `insert` — this is the DB-level half of
 * "중복 이벤트를 식별할 수 있다" (F-PS-011 AC): a caller retrying an
 * ambiguous network failure with the *same* `event_id` lands here as a
 * silent no-op (still `{ ok: true }`), not a `unique_violation` error. A
 * `23505` is handled as a belt-and-suspenders fallback in case a future
 * schema change (or a caller going around this sink) turns the upsert back
 * into a plain insert at the DB level.
 */
export function createSupabaseAnalyticsSink(client: SupabaseClient): AnalyticsSink {
  return {
    async send(event): Promise<AnalyticsSinkResult> {
      const { error } = await client
        .from("analytics_events")
        .upsert(
          {
            id: event.event_id,
            name: event.name,
            ps_sid: event.ps_sid,
            project_id: event.project_id,
            occurred_at: event.occurred_at,
            environment: event.environment,
            properties: event.properties,
          },
          { onConflict: "id", ignoreDuplicates: true }
        )

      if (error) {
        if (error.code === POSTGRES_UNIQUE_VIOLATION) {
          return { ok: true }
        }
        return { ok: false, error: error.message }
      }
      return { ok: true }
    },
  }
}

// ---------------------------------------------------------------------------
// track()
// ---------------------------------------------------------------------------

export type AnalyticsTrackFailure =
  | { kind: "invalid_event"; message: string }
  | { kind: "sink_error"; message: string }
  | { kind: "sink_threw"; message: string }

export type TrackOptions = {
  /**
   * Called (synchronously) whenever `track()` swallows a failure instead of
   * throwing. Optional — a caller that doesn't pass one gets fully silent
   * swallowing, which is still safe (the point of this function), but
   * `apps/web` should pass one wired to its own error reporting so
   * analytics failures are at least observable in ops, per the task brief
   * ("Swallow and report").
   */
  onError?: (failure: AnalyticsTrackFailure) => void
}

/**
 * Validates `event` against the closed union, then hands it to `sink`.
 * This is the one function every call site should use instead of calling
 * `sink.send()` directly — it is the single place that guarantees
 * analytics can never throw into (or reject past) the caller:
 *
 *   - An invalid event (fails `AnalyticsEventSchema`) is swallowed, not
 *     thrown — a caller that got the shape wrong should not take down the
 *     user action it's instrumenting.
 *   - A sink that returns `{ ok: false }` is swallowed.
 *   - A sink that *throws* (network error, whatever) is caught and
 *     swallowed — this is the case task brief singles out explicitly
 *     ("prove that with a test", see tests/track.test.ts).
 *
 * `track()` itself therefore never rejects. `await track(...)` is always
 * safe to leave unhandled from a caller's error-handling perspective (it
 * should still be awaited so the write has a chance to land before the
 * process/request ends, e.g. in a serverless function).
 */
export async function track(
  sink: AnalyticsSink,
  event: AnalyticsEvent,
  options?: TrackOptions
): Promise<void> {
  const parsed = AnalyticsEventSchema.safeParse(event)
  if (!parsed.success) {
    options?.onError?.({
      kind: "invalid_event",
      message: `@previz/analytics: event failed validation, not sent: ${parsed.error.message}`,
    })
    return
  }

  try {
    const result = await sink.send(parsed.data)
    if (!result.ok) {
      options?.onError?.({ kind: "sink_error", message: result.error })
    }
  } catch (thrown) {
    const message = thrown instanceof Error ? thrown.message : String(thrown)
    options?.onError?.({
      kind: "sink_threw",
      message: `@previz/analytics: sink threw instead of returning a result: ${message}`,
    })
  }
}
