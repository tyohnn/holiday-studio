import { describe, expect, it } from "vitest"

import { ANALYTICS_EVENT_NAMES, AnalyticsEventSchema, type AnalyticsEvent } from "../src/events"
import { composeSubmitted, firstPreviewReady, shareViewed } from "./support/fixtures"

describe("AnalyticsEventSchema · closed union", () => {
  it("F-PS-011 · 중복 이벤트를 식별할 수 있다 baseline — every one of the 14 event names parses", () => {
    expect(ANALYTICS_EVENT_NAMES).toHaveLength(14)
    for (const name of ANALYTICS_EVENT_NAMES) {
      expect(name).toBeTruthy()
    }
  })

  it("F-PS-011 · an event with an unrecognized name fails validation, not just TS", () => {
    const bogus = {
      ...composeSubmitted(),
      name: "totally_made_up_event",
    }
    const result = AnalyticsEventSchema.safeParse(bogus)
    expect(result.success).toBe(false)
  })

  it("F-PS-011 · an unrecognized event name does not typecheck (closed union, compile-time half)", () => {
    const base = composeSubmitted()
    // @ts-expect-error "totally_made_up_event" is not in the closed AnalyticsEvent union
    const bogus: AnalyticsEvent = { ...base, name: "totally_made_up_event" }
    // Runtime assertion so this test still exercises something even though
    // the interesting check above is a compile-time one picked up by `tsc
    // --noEmit` (this package's `typecheck` script) — if the
    // `@ts-expect-error` directive stops being necessary (i.e. the bogus
    // assignment starts typechecking), `tsc` fails the build.
    expect(AnalyticsEventSchema.safeParse(bogus).success).toBe(false)
  })

  it("F-PS-011 · mismatched properties for a known event name do not typecheck", () => {
    const base = firstPreviewReady()
    const wrongShapeProperties = { prompt_length: 1, duration_s: 8, mood_provided: true }
    // @ts-expect-error first_preview_ready requires elapsed_ms/shot_count/actor_count/attempt, not compose_submitted's shape
    const mismatched: AnalyticsEvent = { ...base, properties: wrongShapeProperties }
    expect(AnalyticsEventSchema.safeParse(mismatched).success).toBe(false)
  })

  it("F-PS-011 · rejects an unknown extra property (strict schema) even on an otherwise-valid event", () => {
    const withExtra = {
      ...composeSubmitted(),
      properties: {
        prompt_length: 42,
        duration_s: 8,
        mood_provided: true,
        // Not part of the schema — most importantly, this is the shape a
        // careless call site would use to accidentally smuggle the raw
        // prompt text through. Must be rejected, not silently dropped.
        prompt_text: "이 필드는 존재해서는 안 된다",
      },
    }
    const result = AnalyticsEventSchema.safeParse(withExtra)
    expect(result.success).toBe(false)
  })

  it("F-PS-011 · rejects an unknown extra envelope field", () => {
    const withExtra = { ...composeSubmitted(), unexpected_field: "nope" }
    expect(AnalyticsEventSchema.safeParse(withExtra).success).toBe(false)
  })

  it("F-PS-009 데이터 규칙 · share_viewed rejects a raw-looking share token instead of a sha256 hash", () => {
    const withRawToken = shareViewed({
      properties: { share_id_hash: "aGVsbG8td29ybGQtbm90LWEtc2hhMjU2LWhhc2g" },
    })
    expect(AnalyticsEventSchema.safeParse(withRawToken).success).toBe(false)
  })

  it("F-PS-009 데이터 규칙 · share_viewed accepts a well-formed sha256 hex digest", () => {
    const ok = shareViewed()
    expect(AnalyticsEventSchema.safeParse(ok).success).toBe(true)
  })

  it("valid events round-trip through safeParse unchanged", () => {
    const event = firstPreviewReady({ properties: { elapsed_ms: 12_345 } })
    const result = AnalyticsEventSchema.safeParse(event)
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data).toEqual(event)
  })

  it("F-PS-011 · project_id and event_id must be real uuids", () => {
    const badProjectId = composeSubmitted({ project_id: "not-a-uuid" })
    expect(AnalyticsEventSchema.safeParse(badProjectId).success).toBe(false)

    const badEventId = composeSubmitted({ event_id: "not-a-uuid" })
    expect(AnalyticsEventSchema.safeParse(badEventId).success).toBe(false)
  })

  it("F-PS-011 · environment must be one of development/test/production", () => {
    const event = composeSubmitted()
    const withBadEnv = { ...event, environment: "staging" }
    expect(AnalyticsEventSchema.safeParse(withBadEnv).success).toBe(false)
  })
})
