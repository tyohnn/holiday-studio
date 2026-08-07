import { beforeEach, describe, expect, it, vi } from "vitest"
import { alleyEncounter } from "@previz/scene-graph/fixtures"

/**
 * `app/api/studio/[projectId]/revise/route.ts`'s `POST` — specifically the
 * F-PS-011 `revision_requested` emission this task adds (fired at kickoff,
 * once ownership/version lookups have already succeeded, before the
 * durable `revise_scene` workflow run starts) and the `priorVersionSeq`
 * threaded into `reviseSceneWorkflow`'s input for `revision_failed`'s
 * `prior_version_seq` (`lib/studio/scene-workflow.ts`).
 */

const requireSessionIdMock = vi.fn()
vi.mock("@/lib/session", () => ({
  requireSessionId: () => requireSessionIdMock(),
}))

const trackEventMock = vi.fn()
vi.mock("@/lib/analytics/track", () => ({
  trackEvent: (...args: unknown[]) => trackEventMock(...args),
}))

const getProjectMock = vi.fn()
const listVersionsMock = vi.fn()
vi.mock("@previz/storage", () => ({
  createProjectStoreFromEnv: () => ({
    getProject: (...args: unknown[]) => getProjectMock(...args),
    listVersions: (...args: unknown[]) => listVersionsMock(...args),
  }),
}))

const startMock = vi.fn()
vi.mock("workflow/api", () => ({
  start: (...args: unknown[]) => startMock(...args),
}))

function jsonRequest(body: unknown): Request {
  return new Request("http://localhost/api/studio/project-1/revise", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}

const LATEST_VERSION = {
  id: "version-2",
  projectId: "project-1",
  seq: 2,
  graph: alleyEncounter,
  origin: { kind: "generate" as const, prompt: "골목" },
  clampReports: [],
  createdAt: "2026-08-06T00:00:00.000Z",
}

describe("F-PS-011 · revise route — revision_requested", () => {
  beforeEach(() => {
    requireSessionIdMock.mockReset().mockResolvedValue("session-1")
    trackEventMock.mockReset().mockResolvedValue(undefined)
    getProjectMock.mockReset().mockResolvedValue({ ok: true, value: { id: "project-1" } })
    listVersionsMock.mockReset().mockResolvedValue({ ok: true, value: [LATEST_VERSION] })
    startMock.mockReset().mockResolvedValue({ runId: "run-1" })
  })

  it("F-PS-011 · fires revision_requested with request_length and the latest version's seq before starting the workflow", async () => {
    const { POST } = await import("@/app/api/studio/[projectId]/revise/route")

    await POST(jsonRequest({ utterance: "카메라를 더 가까이" }), {
      params: Promise.resolve({ projectId: "project-1" }),
    })

    expect(trackEventMock).toHaveBeenCalledWith({
      name: "revision_requested",
      ps_sid: "session-1",
      project_id: "project-1",
      properties: { request_length: "카메라를 더 가까이".length, prior_version_seq: 2 },
    })
    // ...and revision_requested fires before the workflow starts, not after.
    const trackOrder = trackEventMock.mock.invocationCallOrder[0]
    const startOrder = startMock.mock.invocationCallOrder[0]
    if (trackOrder === undefined || startOrder === undefined) {
      throw new Error("expected both trackEvent and start to have been called")
    }
    expect(trackOrder).toBeLessThan(startOrder)
  })

  it("F-PS-011 · threads priorVersionSeq into reviseSceneWorkflow's input, matching revision_requested's own value", async () => {
    const { POST } = await import("@/app/api/studio/[projectId]/revise/route")

    await POST(jsonRequest({ utterance: "더 밝게" }), {
      params: Promise.resolve({ projectId: "project-1" }),
    })

    expect(startMock).toHaveBeenCalledTimes(1)
    const call = startMock.mock.calls[0]
    if (!call) throw new Error("expected start() to have been called")
    const [, args] = call
    expect((args as [{ priorVersionSeq: number }])[0].priorVersionSeq).toBe(2)
  })

  it("F-PS-011 · an empty utterance never fires revision_requested — validation fails before there's anything to request", async () => {
    const { POST } = await import("@/app/api/studio/[projectId]/revise/route")

    const response = await POST(jsonRequest({ utterance: "   " }), {
      params: Promise.resolve({ projectId: "project-1" }),
    })

    expect(response.status).toBe(400)
    expect(trackEventMock).not.toHaveBeenCalled()
    expect(startMock).not.toHaveBeenCalled()
  })

  it("F-PS-011 · a failing analytics call never breaks the revise kickoff — the workflow still starts", async () => {
    trackEventMock.mockReset().mockRejectedValue(new Error("sink is down"))
    const { POST } = await import("@/app/api/studio/[projectId]/revise/route")

    const response = await POST(jsonRequest({ utterance: "다시 해줘" }), {
      params: Promise.resolve({ projectId: "project-1" }),
    })

    expect(response.status).toBe(200)
    expect(startMock).toHaveBeenCalledTimes(1)
  })
})
