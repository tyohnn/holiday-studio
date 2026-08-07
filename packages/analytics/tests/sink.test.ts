import { describe, expect, it } from "vitest"

import {
  createInMemoryAnalyticsSink,
  noopAnalyticsSink,
  track,
  type AnalyticsTrackFailure,
} from "../src/sink"
import { composeSubmitted } from "./support/fixtures"

describe("noopAnalyticsSink", () => {
  it("always reports success and records nothing observable", async () => {
    const result = await noopAnalyticsSink.send(composeSubmitted())
    expect(result).toEqual({ ok: true })
  })
})

describe("createInMemoryAnalyticsSink", () => {
  it("round-trips events sent to it, in call order", async () => {
    const sink = createInMemoryAnalyticsSink()
    const first = composeSubmitted()
    const second = composeSubmitted()

    await sink.send(first)
    await sink.send(second)

    expect(sink.events).toEqual([first, second])
  })

  it("reset() clears recorded events", async () => {
    const sink = createInMemoryAnalyticsSink()
    await sink.send(composeSubmitted())
    expect(sink.events).toHaveLength(1)

    sink.reset()
    expect(sink.events).toHaveLength(0)
  })

  it("failing: true makes send() throw, for exercising track()'s swallow path", async () => {
    const sink = createInMemoryAnalyticsSink({ failing: true })
    await expect(sink.send(composeSubmitted())).rejects.toThrow()
  })
})

describe("track()", () => {
  it("sends a valid event to the sink", async () => {
    const sink = createInMemoryAnalyticsSink()
    const event = composeSubmitted()

    await track(sink, event)

    expect(sink.events).toEqual([event])
  })

  it("never throws when the event fails validation — swallows and reports via onError", async () => {
    const sink = createInMemoryAnalyticsSink()
    const invalidEvent = { ...composeSubmitted(), project_id: "not-a-uuid" }
    const failures: AnalyticsTrackFailure[] = []

    // No type escape hatch needed: project_id's static type is `string`
    // (the uuid format is a zod runtime refinement, not a TS-level one), so
    // this deliberately-invalid event is still a well-typed `AnalyticsEvent`
    // — exactly the case that proves `track()`'s runtime validation (not
    // just TS) is what actually guards the sink.
    await expect(
      track(sink, invalidEvent, { onError: (f) => failures.push(f) })
    ).resolves.toBeUndefined()

    expect(sink.events).toHaveLength(0)
    expect(failures).toHaveLength(1)
    expect(failures[0]?.kind).toBe("invalid_event")
  })

  it("never throws when the sink itself throws — swallows and reports via onError (task brief: 'prove that with a test')", async () => {
    const throwingSink = createInMemoryAnalyticsSink({ failing: true })
    const failures: AnalyticsTrackFailure[] = []

    await expect(
      track(throwingSink, composeSubmitted(), { onError: (f) => failures.push(f) })
    ).resolves.toBeUndefined()

    expect(failures).toHaveLength(1)
    expect(failures[0]?.kind).toBe("sink_threw")
  })

  it("never throws when the sink returns { ok: false } — swallows and reports via onError", async () => {
    const rejectingSink = {
      async send() {
        return { ok: false as const, error: "simulated write failure" }
      },
    }
    const failures: AnalyticsTrackFailure[] = []

    await expect(
      track(rejectingSink, composeSubmitted(), { onError: (f) => failures.push(f) })
    ).resolves.toBeUndefined()

    expect(failures).toEqual([{ kind: "sink_error", message: "simulated write failure" }])
  })

  it("does not require onError — silent swallowing is the default, and still never throws", async () => {
    const throwingSink = createInMemoryAnalyticsSink({ failing: true })
    await expect(track(throwingSink, composeSubmitted())).resolves.toBeUndefined()
  })
})
