/**
 * Server-only bridge into `@previz/analytics` (F-PS-011, docs/audit/00-summary.md
 * §G-1). Every Server Action / route handler / workflow step in `apps/web`
 * that wants to record a product-analytics event calls `trackEvent` here
 * instead of importing `@previz/analytics`'s Supabase-backed sink
 * directly — this is the one place that constructs it, fills in the
 * envelope fields a call site shouldn't have to think about (`event_id`,
 * `occurred_at`, `environment`), and guarantees a failure here can never
 * throw into (or reject past) the caller.
 *
 * Server-only for the same reason `@/lib/session.ts` is (see that file's
 * header): the `server-only` package is not a declared dependency of
 * `apps/web`, and every Supabase-backed export this module imports already
 * goes through `@previz/analytics`'s own `server-only-guard.ts`
 * transitively (via `createSupabaseAnalyticsSink`/
 * `createSupabaseServiceClient`/`loadAnalyticsConfigFromEnv`) — a client
 * bundle that tried to pull this file in would already throw there before
 * reaching any code below.
 *
 * A browser-originated action (Shot Timeline play/scrub, guide video
 * export) never imports this file directly — it goes through a Server
 * Action (`@/app/studio/[projectId]/analytics-actions.ts`) that calls
 * `trackEvent` on the server's behalf, same as every other server-only
 * dependency (`@previz/storage`) in this app.
 */
import {
  createSupabaseAnalyticsSink,
  createSupabaseServiceClient,
  loadAnalyticsConfigFromEnv,
  noopAnalyticsSink,
  track,
  type AnalyticsEnvironment,
  type AnalyticsEvent,
  type AnalyticsSink,
} from "@previz/analytics"

/**
 * Distributes `Omit` over a union so each event variant keeps its own
 * `properties` shape instead of collapsing to the union's common keys —
 * a plain `Omit<AnalyticsEvent, ...>` would lose the `name`-keyed
 * discrimination `AnalyticsEventSchema`'s `discriminatedUnion` (and every
 * call site below) relies on.
 */
type DistributiveOmit<T, K extends keyof T> = T extends unknown ? Omit<T, K> : never

/**
 * What a call site provides — every `AnalyticsEvent` field except the
 * three envelope fields this module fills in itself (`event_id`,
 * `occurred_at`, `environment`).
 */
export type TrackableEvent = DistributiveOmit<
  AnalyticsEvent,
  "event_id" | "occurred_at" | "environment"
>

/**
 * F-PS-011 AC "개발·테스트 이벤트를 운영 지표에서 분리한다" — `NODE_ENV` is
 * the same signal `@/lib/session.ts`/`proxy.ts`/`@/app/invite/actions.ts`
 * already read for their own prod/dev branches, so this reuses it rather
 * than inventing a second env var.
 */
function resolveEnvironment(): AnalyticsEnvironment {
  const nodeEnv = process.env.NODE_ENV
  if (nodeEnv === "production") return "production"
  if (nodeEnv === "test") return "test"
  return "development"
}

let cachedSink: AnalyticsSink | null = null

/**
 * Lazily constructs the real Supabase sink, once per server process (or
 * per lambda invocation). Falls back to `noopAnalyticsSink` — never
 * throws — if the required env vars aren't set (e.g. a preview
 * environment without a Supabase stack wired up yet): analytics being
 * unconfigured must never fail the user action it's attached to.
 */
function getSink(): AnalyticsSink {
  if (cachedSink) return cachedSink
  try {
    const config = loadAnalyticsConfigFromEnv()
    cachedSink = createSupabaseAnalyticsSink(createSupabaseServiceClient(config))
  } catch (error) {
    console.error(
      "[analytics] could not configure the Supabase sink — falling back to no-op:",
      error
    )
    cachedSink = noopAnalyticsSink
  }
  return cachedSink
}

/**
 * The one function every call site in `apps/web` uses to record an event.
 * Fills in `event_id`/`occurred_at`/`environment`, then hands off to
 * `@previz/analytics`'s own `track()` — which already guarantees this
 * never throws or rejects, even if the event fails schema validation or
 * the sink itself fails. The outer `try/catch` is defense-in-depth for
 * this module's own envelope-construction code, not a hedge against
 * `track()` (task brief / `packages/analytics/src/sink.ts`'s docstring:
 * "Never throw into the caller" — every call site here is safe to `await`
 * unguarded).
 */
export async function trackEvent(event: TrackableEvent): Promise<void> {
  try {
    const fullEvent = {
      ...event,
      event_id: crypto.randomUUID(),
      occurred_at: new Date().toISOString(),
      environment: resolveEnvironment(),
    } as AnalyticsEvent

    await track(getSink(), fullEvent, {
      onError: (failure) => {
        console.error(`[analytics] ${event.name} (${failure.kind}): ${failure.message}`)
      },
    })
  } catch (error) {
    console.error(`[analytics] trackEvent threw unexpectedly for "${event.name}":`, error)
  }
}
