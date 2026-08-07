import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

/**
 * `@/lib/analytics/track.ts` — the server-only bridge every Server
 * Action/route/workflow step in this app calls instead of importing
 * `@previz/analytics`'s Supabase-backed sink directly. Covers: envelope
 * fields get filled in, `environment` resolves from `NODE_ENV`, and —
 * per the task brief — a failing sink (or a sink that can't even be
 * constructed) never breaks the caller.
 */

const trackMock = vi.fn()
const createSupabaseAnalyticsSinkMock = vi.fn()
const createSupabaseServiceClientMock = vi.fn()
const loadAnalyticsConfigFromEnvMock = vi.fn()
const noopSinkSentinel = { send: vi.fn() }

vi.mock("@previz/analytics", () => ({
  track: (...args: unknown[]) => trackMock(...args),
  createSupabaseAnalyticsSink: (...args: unknown[]) => createSupabaseAnalyticsSinkMock(...args),
  createSupabaseServiceClient: (...args: unknown[]) => createSupabaseServiceClientMock(...args),
  loadAnalyticsConfigFromEnv: (...args: unknown[]) => loadAnalyticsConfigFromEnvMock(...args),
  noopAnalyticsSink: noopSinkSentinel,
}))

// Next.js's build-time typecheck augments `NodeJS.ProcessEnv.NODE_ENV` as
// readonly, so a direct `process.env.NODE_ENV = ...`/`delete` (which plain
// `tsc --noEmit` outside `next build` doesn't flag, but `next build`'s own
// check does) fails there. `vi.stubEnv`/`vi.unstubAllEnvs` are vitest's
// sanctioned way to stub `process.env` for exactly this reason.
function setNodeEnv(value: string) {
  vi.stubEnv("NODE_ENV", value)
}

/** `mock.calls[n]` is `any[] | undefined` under `noUncheckedIndexedAccess` — this narrows it without a non-null assertion. */
function nthCallOf(mock: { mock: { calls: unknown[][] } }, index: number): unknown[] {
  const call = mock.mock.calls[index]
  if (!call) throw new Error(`expected mock to have a call at index ${index}`)
  return call
}

describe("@/lib/analytics/track", () => {
  beforeEach(() => {
    trackMock.mockReset().mockResolvedValue(undefined)
    createSupabaseAnalyticsSinkMock.mockReset()
    createSupabaseServiceClientMock.mockReset()
    loadAnalyticsConfigFromEnvMock.mockReset()
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it("fills in event_id (a uuid), occurred_at (ISO 8601), and environment, then hands the event to track()", async () => {
    setNodeEnv("test")
    loadAnalyticsConfigFromEnvMock.mockReturnValue({ supabaseUrl: "http://x", serviceRoleKey: "key" })
    const fakeSink = { send: vi.fn() }
    createSupabaseAnalyticsSinkMock.mockReturnValue(fakeSink)

    const { trackEvent } = await import("@/lib/analytics/track")
    await trackEvent({
      name: "compose_submitted",
      ps_sid: "sid-1",
      project_id: "11111111-1111-1111-1111-111111111111",
      properties: { prompt_length: 10, duration_s: 8, mood_provided: false },
    })

    expect(trackMock).toHaveBeenCalledTimes(1)
    const [sinkArg, eventArg] = nthCallOf(trackMock, 0)
    expect(sinkArg).toBe(fakeSink)
    expect((eventArg as { event_id: string }).event_id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
    )
    expect((eventArg as { occurred_at: string }).occurred_at).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/
    )
    expect((eventArg as { environment: string }).environment).toBe("test")
    expect((eventArg as { name: string }).name).toBe("compose_submitted")
  })

  it("NODE_ENV=production resolves environment to production", async () => {
    setNodeEnv("production")
    loadAnalyticsConfigFromEnvMock.mockReturnValue({ supabaseUrl: "http://x", serviceRoleKey: "key" })
    createSupabaseAnalyticsSinkMock.mockReturnValue({ send: vi.fn() })

    const { trackEvent } = await import("@/lib/analytics/track")
    await trackEvent({
      name: "compose_submitted",
      ps_sid: "sid-1",
      project_id: "11111111-1111-1111-1111-111111111111",
      properties: { prompt_length: 10, duration_s: 8, mood_provided: false },
    })

    const [, eventArg] = nthCallOf(trackMock, 0)
    expect((eventArg as { environment: string }).environment).toBe("production")
  })

  it("an unrecognized NODE_ENV (not 'production' or 'test') resolves environment to development", async () => {
    setNodeEnv("staging")
    loadAnalyticsConfigFromEnvMock.mockReturnValue({ supabaseUrl: "http://x", serviceRoleKey: "key" })
    createSupabaseAnalyticsSinkMock.mockReturnValue({ send: vi.fn() })

    const { trackEvent } = await import("@/lib/analytics/track")
    await trackEvent({
      name: "compose_submitted",
      ps_sid: "sid-1",
      project_id: "11111111-1111-1111-1111-111111111111",
      properties: { prompt_length: 10, duration_s: 8, mood_provided: false },
    })

    const [, eventArg] = nthCallOf(trackMock, 0)
    expect((eventArg as { environment: string }).environment).toBe("development")
  })

  it("falls back to the no-op sink (never throws) when the sink can't be configured — e.g. missing Supabase env vars", async () => {
    loadAnalyticsConfigFromEnvMock.mockImplementation(() => {
      throw new Error("missing SUPABASE_URL")
    })

    const { trackEvent } = await import("@/lib/analytics/track")
    await expect(
      trackEvent({
        name: "compose_submitted",
        ps_sid: "sid-1",
        project_id: "11111111-1111-1111-1111-111111111111",
        properties: { prompt_length: 10, duration_s: 8, mood_provided: false },
      })
    ).resolves.toBeUndefined()

    expect(trackMock).toHaveBeenCalledTimes(1)
    const [sinkArg] = nthCallOf(trackMock, 0)
    expect(sinkArg).toBe(noopSinkSentinel)
  })

  it("never throws when @previz/analytics's track() itself throws", async () => {
    loadAnalyticsConfigFromEnvMock.mockReturnValue({ supabaseUrl: "http://x", serviceRoleKey: "key" })
    createSupabaseAnalyticsSinkMock.mockReturnValue({ send: vi.fn() })
    trackMock.mockRejectedValue(new Error("network is down"))

    const { trackEvent } = await import("@/lib/analytics/track")
    await expect(
      trackEvent({
        name: "compose_submitted",
        ps_sid: "sid-1",
        project_id: "11111111-1111-1111-1111-111111111111",
        properties: { prompt_length: 10, duration_s: 8, mood_provided: false },
      })
    ).resolves.toBeUndefined()
  })

  it("constructs the Supabase sink only once and reuses it across calls", async () => {
    loadAnalyticsConfigFromEnvMock.mockReturnValue({ supabaseUrl: "http://x", serviceRoleKey: "key" })
    createSupabaseAnalyticsSinkMock.mockReturnValue({ send: vi.fn() })

    const { trackEvent } = await import("@/lib/analytics/track")
    const event = {
      name: "compose_submitted" as const,
      ps_sid: "sid-1",
      project_id: "11111111-1111-1111-1111-111111111111",
      properties: { prompt_length: 10, duration_s: 8, mood_provided: false },
    }
    await trackEvent(event)
    await trackEvent(event)

    expect(createSupabaseAnalyticsSinkMock).toHaveBeenCalledTimes(1)
    expect(trackMock).toHaveBeenCalledTimes(2)
  })
})
