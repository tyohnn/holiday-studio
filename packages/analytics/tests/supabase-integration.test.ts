import { afterEach, beforeAll, describe, expect, it } from "vitest"

import { createSupabaseAnalyticsSink, track, type AnalyticsTrackFailure } from "../src/sink"
import {
  anonClient,
  createTestProject,
  deleteTestProjects,
  ensureStackReachable,
  serviceRoleClient,
} from "./support/supabase"
import { composeSubmitted, firstPreviewReady } from "./support/fixtures"

beforeAll(ensureStackReachable)

const createdProjectIds: string[] = []

afterEach(async () => {
  await deleteTestProjects(createdProjectIds)
  createdProjectIds.length = 0
})

describe("createSupabaseAnalyticsSink · writes land", () => {
  it("F-PS-011 · track() against the Supabase sink persists a row queryable by service role", async () => {
    const project = await createTestProject()
    createdProjectIds.push(project.id)
    const sink = createSupabaseAnalyticsSink(serviceRoleClient)

    const event = composeSubmitted({
      project_id: project.id,
      properties: { prompt_length: 77, duration_s: 10, mood_provided: false },
    })

    await track(sink, event)

    const { data, error } = await serviceRoleClient
      .from("analytics_events")
      .select("id, name, ps_sid, project_id, environment, occurred_at, properties")
      .eq("id", event.event_id)
      .single<{
        id: string
        name: string
        ps_sid: string
        project_id: string
        environment: string
        occurred_at: string
        properties: unknown
      }>()

    expect(error).toBeNull()
    if (!data) throw new Error("expected row not found")

    // occurred_at is compared by instant, not by string: PostgREST
    // normalizes the timestamptz's on-the-wire representation (e.g.
    // "+00:00" instead of the "Z" this fixture sends), which is a lossless
    // but non-identical string round-trip.
    expect(new Date(data.occurred_at).getTime()).toBe(new Date(event.occurred_at).getTime())
    expect({ ...data, occurred_at: undefined }).toEqual({
      id: event.event_id,
      name: "compose_submitted",
      ps_sid: event.ps_sid,
      project_id: project.id,
      environment: "production",
      occurred_at: undefined,
      properties: { prompt_length: 77, duration_s: 10, mood_provided: false },
    })
  })

  it("F-PS-011 · 중복 이벤트를 식별할 수 있다 — resending the same event_id upserts to one row, not two", async () => {
    const project = await createTestProject()
    createdProjectIds.push(project.id)
    const sink = createSupabaseAnalyticsSink(serviceRoleClient)

    const event = firstPreviewReady({ project_id: project.id })

    // Simulate a caller retrying after an ambiguous network failure: same
    // event_id, sent twice.
    await track(sink, event)
    await track(sink, event)

    const { data, error } = await serviceRoleClient
      .from("analytics_events")
      .select("id")
      .eq("id", event.event_id)

    expect(error).toBeNull()
    expect(data).toHaveLength(1)
  })

  it("a project_id with no matching projects row is rejected (FK), and track() swallows it rather than throwing", async () => {
    const sink = createSupabaseAnalyticsSink(serviceRoleClient)
    const orphanEvent = composeSubmitted() // project_id is a fresh uuid, never inserted into projects

    const failures: AnalyticsTrackFailure[] = []
    await track(sink, orphanEvent, { onError: (f) => failures.push(f) })

    expect(failures).toHaveLength(1)
    expect(failures[0]?.kind).toBe("sink_error")

    const { data } = await serviceRoleClient
      .from("analytics_events")
      .select("id")
      .eq("id", orphanEvent.event_id)
    expect(data).toEqual([])
  })
})

describe("RLS · anon cannot read analytics_events", () => {
  it("F-PS-011 · anon has no SELECT grant — a client-key read returns no rows", async () => {
    const project = await createTestProject()
    createdProjectIds.push(project.id)
    const sink = createSupabaseAnalyticsSink(serviceRoleClient)
    const event = composeSubmitted({ project_id: project.id })
    await track(sink, event)

    // Confirm the row really exists (service role can see it) before
    // proving anon can't.
    const asService = await serviceRoleClient
      .from("analytics_events")
      .select("id")
      .eq("id", event.event_id)
      .single()
    expect(asService.data).not.toBeNull()

    const asAnon = await anonClient
      .from("analytics_events")
      .select("id")
      .eq("id", event.event_id)

    // anon has neither a GRANT nor an RLS policy on this table (see the
    // migration): Postgres denies the read at the privilege-check layer,
    // before RLS is even evaluated, so this comes back as an error, not an
    // empty success result.
    expect(asAnon.error).not.toBeNull()
    expect(asAnon.data).toBeNull()
  })

  it("F-PS-011 · anon cannot write to analytics_events either", async () => {
    const project = await createTestProject()
    createdProjectIds.push(project.id)

    const result = await anonClient.from("analytics_events").insert({
      id: globalThis.crypto.randomUUID(),
      name: "compose_submitted",
      ps_sid: "sess-anon-attempt",
      project_id: project.id,
      environment: "production",
      occurred_at: new Date().toISOString(),
      properties: {},
    })

    expect(result.error).not.toBeNull()
  })
})
