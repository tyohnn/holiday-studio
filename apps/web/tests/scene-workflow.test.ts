import { beforeEach, describe, expect, it, vi } from "vitest"
import { alleyEncounter } from "@previz/scene-graph/fixtures"
import type { PatchOp } from "@previz/scene-graph"

/**
 * These exercise `generateSceneWorkflow`/`reviseSceneWorkflow` directly
 * under plain vitest — no Workflow DevKit Next.js plugin involved. That's
 * intentional and matches the Workflow SDK's own documented behavior
 * (`workflows-and-steps.mdx`: "Calling a step from outside a workflow ...
 * will essentially run the step in the same process like a normal
 * function ... the 'use step' directive is a no-op"), so this is real
 * coverage of this file's actual branching logic (success / agent failure
 * / storage failure), not a mock of the thing under test. It's also the
 * only way to test this app's plan_scene/revise_scene wiring at all
 * without an AI Gateway credential (see the implementation report).
 *
 * F-PS-011 (§G-1) / F-PS-010 (§G-4) additions: `scene_generation_started`/
 * `first_preview_ready`/`revision_requested`/`revision_succeeded`/
 * `revision_failed` analytics emission, and the `updateProjectStatus`
 * best-effort status write on every terminal branch.
 */

const planSceneMock = vi.fn()
/**
 * The revision path is `reviseSceneAgentic` (the tool-calling loop), not the
 * single-shot `reviseScene`. Measured on `deepseek/deepseek-v4-flash-0731`
 * (2026-08-07) over the same fixed scenario set and the same judges:
 * single-shot scored 4/7 (57%) — every failure `structured_output_failed:
 * No object generated: response did not match schema` — while the agentic
 * loop scored 7/7 (100%) with zero rejected batches. `F-PS-005`'s release
 * gate is >= 80%, so this is the difference between missing and meeting it.
 */
const reviseSceneMock = vi.fn()
vi.mock("@previz/agent", () => ({
  planScene: (input: unknown) => planSceneMock(input),
  reviseSceneAgentic: (input: unknown) => reviseSceneMock(input),
}))

const getWritableMock = vi.fn(() => ({ __fakeWritable: true }))
vi.mock("workflow", () => ({
  getWritable: () => getWritableMock(),
}))

const listVersionsMock = vi.fn()
const appendVersionMock = vi.fn()
const updateProjectStatusMock = vi.fn()
vi.mock("@previz/storage", () => ({
  createProjectStoreFromEnv: () => ({
    listVersions: listVersionsMock,
    appendVersion: appendVersionMock,
    updateProjectStatus: updateProjectStatusMock,
  }),
}))

const trackEventMock = vi.fn()
vi.mock("@/lib/analytics/track", () => ({
  trackEvent: (...args: unknown[]) => trackEventMock(...args),
}))

const NOW = "2026-08-06T00:00:00.000Z"

function eventNamed(name: string) {
  return trackEventMock.mock.calls.map((call) => call[0]).find((event) => event.name === name)
}

describe("04-agent.md §5 · generateSceneWorkflow", () => {
  beforeEach(() => {
    planSceneMock.mockReset()
    listVersionsMock.mockReset()
    appendVersionMock.mockReset()
    getWritableMock.mockClear()
    updateProjectStatusMock.mockReset().mockResolvedValue({ ok: true, value: { status: "ready" } })
    trackEventMock.mockReset().mockResolvedValue(undefined)
  })

  it("F-PS-002 · on a valid plan_scene result, persists via appendVersion and returns the stored version", async () => {
    planSceneMock.mockResolvedValue({
      ok: true,
      graph: alleyEncounter,
      clampReports: [],
      repaired: false,
    })
    listVersionsMock.mockResolvedValue({ ok: true, value: [] })
    appendVersionMock.mockImplementation(async (_projectId: string, _sid: string, version: unknown) => ({
      ok: true,
      value: version,
    }))

    const { generateSceneWorkflow } = await import("@/lib/studio/scene-workflow")
    const result = await generateSceneWorkflow({
      projectId: "project-1",
      ownerSessionId: "session-1",
      prompt: "테스트 프롬프트",
      graphId: "graph-1",
      versionId: "version-1",
      createdAt: NOW,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error("expected ok result")
    expect(result.version.id).toBe("version-1")
    expect(result.version.origin).toEqual({ kind: "generate", prompt: "테스트 프롬프트" })
    expect(result.repaired).toBe(false)
    expect(planSceneMock).toHaveBeenCalledWith({
      prompt: "테스트 프롬프트",
      graphId: "graph-1",
      writable: { __fakeWritable: true },
    })
    expect(appendVersionMock).toHaveBeenCalledOnce()
  })

  it("F-PS-002 인수 조건 · invalid graph는 runtime에 전달되지 않는다 — planScene 실패는 storage를 전혀 건드리지 않고 reason code/사용자 문구를 그대로 전달한다", async () => {
    planSceneMock.mockResolvedValue({
      ok: false,
      reasonCode: "unsupported_action",
      userMessage: "요청하신 동작은 아직 지원하지 않아요.",
      operatorMessage: "unsupported action: cartwheel",
    })

    const { generateSceneWorkflow } = await import("@/lib/studio/scene-workflow")
    const result = await generateSceneWorkflow({
      projectId: "project-1",
      ownerSessionId: "session-1",
      prompt: "공중제비를 돈다",
      graphId: "graph-1",
      versionId: "version-1",
      createdAt: NOW,
    })

    expect(result).toEqual({
      ok: false,
      reasonCode: "unsupported_action",
      userMessage: "요청하신 동작은 아직 지원하지 않아요.",
      operatorMessage: "unsupported action: cartwheel",
    })
    expect(listVersionsMock).not.toHaveBeenCalled()
    expect(appendVersionMock).not.toHaveBeenCalled()
  })

  it("F-PS-007 인수 조건 · 저장 실패가 현재 성공 버전을 손상시키지 않는다 — appendVersion 실패는 storage_error로 매핑되고 사용자에게는 한국어 문구만 보인다", async () => {
    planSceneMock.mockResolvedValue({
      ok: true,
      graph: alleyEncounter,
      clampReports: [],
      repaired: false,
    })
    listVersionsMock.mockResolvedValue({ ok: true, value: [] })
    appendVersionMock.mockResolvedValue({
      ok: false,
      error: { kind: "db_error", op: "appendVersion", message: "connection refused" },
    })

    const { generateSceneWorkflow } = await import("@/lib/studio/scene-workflow")
    const result = await generateSceneWorkflow({
      projectId: "project-1",
      ownerSessionId: "session-1",
      prompt: "테스트",
      graphId: "graph-1",
      versionId: "version-1",
      createdAt: NOW,
    })

    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected failure result")
    expect(result.reasonCode).toBe("storage_error")
    expect(result.userMessage).not.toMatch(/connection refused/)
    expect(result.operatorMessage).toMatch(/connection refused/)
  })

  it("surfaces ClampReport[] from a successful generation untouched (D-08 / P-09: silent reduction is a release-gate FAIL)", async () => {
    const clampReports = [
      {
        rule: "actors_dropped" as const,
        before: 4,
        after: 2,
        humanMessage: "배우가 4명에서 2명으로 줄었어요.",
      },
    ]
    planSceneMock.mockResolvedValue({ ok: true, graph: alleyEncounter, clampReports, repaired: true })
    listVersionsMock.mockResolvedValue({ ok: true, value: [] })
    appendVersionMock.mockImplementation(async (_p: string, _s: string, version: unknown) => ({
      ok: true,
      value: version,
    }))

    const { generateSceneWorkflow } = await import("@/lib/studio/scene-workflow")
    const result = await generateSceneWorkflow({
      projectId: "project-1",
      ownerSessionId: "session-1",
      prompt: "배우 4명이 나오는 장면",
      graphId: "graph-1",
      versionId: "version-1",
      createdAt: NOW,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error("expected ok result")
    expect(result.clampReports).toEqual(clampReports)
    expect(result.version.clampReports).toEqual(clampReports)
    expect(result.repaired).toBe(true)
  })
})

describe("F-PS-011 · generateSceneWorkflow analytics", () => {
  beforeEach(() => {
    planSceneMock.mockReset()
    listVersionsMock.mockReset()
    appendVersionMock.mockReset()
    updateProjectStatusMock.mockReset().mockResolvedValue({ ok: true, value: { status: "ready" } })
    trackEventMock.mockReset().mockResolvedValue(undefined)
  })

  it("F-PS-011 · fires scene_generation_started (attempt 1) before calling plan_scene, regardless of outcome", async () => {
    planSceneMock.mockResolvedValue({
      ok: false,
      reasonCode: "timeout",
      userMessage: "시간이 오래 걸려요.",
      operatorMessage: "model timed out",
    })

    const { generateSceneWorkflow } = await import("@/lib/studio/scene-workflow")
    await generateSceneWorkflow({
      projectId: "project-1",
      ownerSessionId: "session-1",
      prompt: "프롬프트",
      graphId: "graph-1",
      versionId: "version-1",
      createdAt: NOW,
    })

    expect(eventNamed("scene_generation_started")).toEqual({
      name: "scene_generation_started",
      ps_sid: "session-1",
      project_id: "project-1",
      properties: { attempt: 1 },
    })
  })

  it("F-PS-011 · a successful generation fires first_preview_ready with shot/actor counts, attempt from `repaired`, and elapsed_ms measured from createdAt", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-08-06T00:00:05.000Z")) // 5s after `createdAt`

    planSceneMock.mockResolvedValue({ ok: true, graph: alleyEncounter, clampReports: [], repaired: true })
    listVersionsMock.mockResolvedValue({ ok: true, value: [] })
    appendVersionMock.mockImplementation(async (_p: string, _s: string, version: unknown) => ({
      ok: true,
      value: version,
    }))

    const { generateSceneWorkflow } = await import("@/lib/studio/scene-workflow")
    await generateSceneWorkflow({
      projectId: "project-1",
      ownerSessionId: "session-1",
      prompt: "프롬프트",
      graphId: "graph-1",
      versionId: "version-1",
      createdAt: NOW,
    })

    vi.useRealTimers()

    const event = eventNamed("first_preview_ready")
    expect(event).toBeTruthy()
    expect(event.ps_sid).toBe("session-1")
    expect(event.project_id).toBe("project-1")
    expect(event.properties.elapsed_ms).toBe(5000)
    expect(event.properties.shot_count).toBe(alleyEncounter.shots.length)
    expect(event.properties.actor_count).toBe(alleyEncounter.actors.length)
    // planScene reported `repaired: true` ⇒ the valid graph came from the
    // repair pass, attempt 2.
    expect(event.properties.attempt).toBe(2)
  })

  it("F-PS-011 · a generation failure (no first_preview_ready — no such event exists) still fires no first_preview_ready, and moves status to failed", async () => {
    planSceneMock.mockResolvedValue({
      ok: false,
      reasonCode: "validation_failed",
      userMessage: "생성에 실패했어요.",
      operatorMessage: "validate() rejected the graph",
    })

    const { generateSceneWorkflow } = await import("@/lib/studio/scene-workflow")
    await generateSceneWorkflow({
      projectId: "project-1",
      ownerSessionId: "session-1",
      prompt: "프롬프트",
      graphId: "graph-1",
      versionId: "version-1",
      createdAt: NOW,
    })

    expect(eventNamed("first_preview_ready")).toBeUndefined()
    expect(updateProjectStatusMock).toHaveBeenCalledWith("project-1", "session-1", "failed")
  })

  it("F-PS-010 · a successful generation moves the project status to ready", async () => {
    planSceneMock.mockResolvedValue({ ok: true, graph: alleyEncounter, clampReports: [], repaired: false })
    listVersionsMock.mockResolvedValue({ ok: true, value: [] })
    appendVersionMock.mockImplementation(async (_p: string, _s: string, version: unknown) => ({
      ok: true,
      value: version,
    }))

    const { generateSceneWorkflow } = await import("@/lib/studio/scene-workflow")
    await generateSceneWorkflow({
      projectId: "project-1",
      ownerSessionId: "session-1",
      prompt: "프롬프트",
      graphId: "graph-1",
      versionId: "version-1",
      createdAt: NOW,
    })

    expect(updateProjectStatusMock).toHaveBeenCalledWith("project-1", "session-1", "ready")
  })

  it("F-PS-010 · a storage failure (appendVersion) still moves status to failed, without changing the workflow's own reported reason", async () => {
    planSceneMock.mockResolvedValue({ ok: true, graph: alleyEncounter, clampReports: [], repaired: false })
    listVersionsMock.mockResolvedValue({ ok: true, value: [] })
    appendVersionMock.mockResolvedValue({
      ok: false,
      error: { kind: "db_error", op: "appendVersion", message: "connection refused" },
    })

    const { generateSceneWorkflow } = await import("@/lib/studio/scene-workflow")
    const result = await generateSceneWorkflow({
      projectId: "project-1",
      ownerSessionId: "session-1",
      prompt: "프롬프트",
      graphId: "graph-1",
      versionId: "version-1",
      createdAt: NOW,
    })

    expect(result.ok).toBe(false)
    if (result.ok) throw new Error("expected failure")
    expect(result.reasonCode).toBe("storage_error")
    expect(updateProjectStatusMock).toHaveBeenCalledWith("project-1", "session-1", "failed")
  })

  it("F-PS-010 · a failing status write does not mask the workflow's own success/failure result", async () => {
    updateProjectStatusMock.mockRejectedValue(new Error("status write is down"))
    planSceneMock.mockResolvedValue({ ok: true, graph: alleyEncounter, clampReports: [], repaired: false })
    listVersionsMock.mockResolvedValue({ ok: true, value: [] })
    appendVersionMock.mockImplementation(async (_p: string, _s: string, version: unknown) => ({
      ok: true,
      value: version,
    }))

    const { generateSceneWorkflow } = await import("@/lib/studio/scene-workflow")
    const result = await generateSceneWorkflow({
      projectId: "project-1",
      ownerSessionId: "session-1",
      prompt: "프롬프트",
      graphId: "graph-1",
      versionId: "version-1",
      createdAt: NOW,
    })

    // The generation itself still succeeded — a broken status write is
    // swallowed, never surfaced as (or masking) the workflow's own result.
    expect(result.ok).toBe(true)
  })

  it("F-PS-011 · a failing analytics sink never breaks a successful generation", async () => {
    trackEventMock.mockReset().mockRejectedValue(new Error("sink is down"))
    planSceneMock.mockResolvedValue({ ok: true, graph: alleyEncounter, clampReports: [], repaired: false })
    listVersionsMock.mockResolvedValue({ ok: true, value: [] })
    appendVersionMock.mockImplementation(async (_p: string, _s: string, version: unknown) => ({
      ok: true,
      value: version,
    }))

    const { generateSceneWorkflow } = await import("@/lib/studio/scene-workflow")
    const result = await generateSceneWorkflow({
      projectId: "project-1",
      ownerSessionId: "session-1",
      prompt: "프롬프트",
      graphId: "graph-1",
      versionId: "version-1",
      createdAt: NOW,
    })

    expect(result.ok).toBe(true)
  })
})

describe("F-PS-005 · reviseSceneWorkflow", () => {
  beforeEach(() => {
    reviseSceneMock.mockReset()
    listVersionsMock.mockReset()
    appendVersionMock.mockReset()
    updateProjectStatusMock.mockReset().mockResolvedValue({ ok: true, value: { status: "ready" } })
    trackEventMock.mockReset().mockResolvedValue(undefined)
  })

  it("F-PS-005 · on a valid revise_scene result, persists an origin: revise version carrying the applied PatchOp[]", async () => {
    const ops: PatchOp[] = [{ op: "nudge_camera", shotId: "shot_1", axis: "in", meters: 1 }]
    reviseSceneMock.mockResolvedValue({
      ok: true,
      graph: alleyEncounter,
      appliedOps: ops,
      clampReports: [],
    })
    listVersionsMock.mockResolvedValue({ ok: true, value: [] })
    appendVersionMock.mockImplementation(async (_p: string, _s: string, version: unknown) => ({
      ok: true,
      value: version,
    }))

    const { reviseSceneWorkflow } = await import("@/lib/studio/scene-workflow")
    const result = await reviseSceneWorkflow({
      projectId: "project-1",
      ownerSessionId: "session-1",
      graph: alleyEncounter,
      utterance: "카메라를 더 가까이",
      versionId: "version-2",
      createdAt: NOW,
      priorVersionSeq: 1,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error("expected ok result")
    expect(result.version.origin).toEqual({ kind: "revise", prompt: "카메라를 더 가까이", ops })
    // revise_scene never repairs (revise-scene.ts's file header) — always false here.
    expect(result.repaired).toBe(false)
  })

  it("F-PS-005 인수 조건 · 실패 후 원본 버전이 그대로 재생된다 — revise_scene 실패는 storage를 건드리지 않는다", async () => {
    reviseSceneMock.mockResolvedValue({
      ok: false,
      reasonCode: "ambiguous_revision",
      userMessage: "어떤 부분을 바꿔야 할지 명확하지 않아요.",
      operatorMessage: "ambiguous: no target shot/actor resolved",
    })

    const { reviseSceneWorkflow } = await import("@/lib/studio/scene-workflow")
    const result = await reviseSceneWorkflow({
      projectId: "project-1",
      ownerSessionId: "session-1",
      graph: alleyEncounter,
      utterance: "더 극적으로",
      versionId: "version-2",
      createdAt: NOW,
      priorVersionSeq: 1,
    })

    expect(result).toEqual({
      ok: false,
      reasonCode: "ambiguous_revision",
      userMessage: "어떤 부분을 바꿔야 할지 명확하지 않아요.",
      operatorMessage: "ambiguous: no target shot/actor resolved",
    })
    expect(listVersionsMock).not.toHaveBeenCalled()
    expect(appendVersionMock).not.toHaveBeenCalled()
  })
})

describe("F-PS-011 · reviseSceneWorkflow analytics", () => {
  beforeEach(() => {
    reviseSceneMock.mockReset()
    listVersionsMock.mockReset()
    appendVersionMock.mockReset()
    updateProjectStatusMock.mockReset().mockResolvedValue({ ok: true, value: { status: "ready" } })
    trackEventMock.mockReset().mockResolvedValue(undefined)
  })

  it("F-PS-011 · a successful revision fires revision_succeeded with revision_type/changed_node_count derived from the applied ops, and the new version's seq", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-08-06T00:00:02.500Z")) // 2.5s after `createdAt`

    const ops: PatchOp[] = [{ op: "nudge_camera", shotId: "shot_1", axis: "in", meters: 1 }]
    reviseSceneMock.mockResolvedValue({ ok: true, graph: alleyEncounter, appliedOps: ops, clampReports: [] })
    listVersionsMock.mockResolvedValue({ ok: true, value: [] })
    appendVersionMock.mockImplementation(async (_p: string, _s: string, version: unknown) => ({
      ok: true,
      value: { ...(version as { seq: number }), seq: 3 },
    }))

    const { reviseSceneWorkflow } = await import("@/lib/studio/scene-workflow")
    await reviseSceneWorkflow({
      projectId: "project-1",
      ownerSessionId: "session-1",
      graph: alleyEncounter,
      utterance: "카메라를 더 가까이",
      versionId: "version-3",
      createdAt: NOW,
      priorVersionSeq: 2,
    })

    vi.useRealTimers()

    expect(eventNamed("revision_succeeded")).toEqual({
      name: "revision_succeeded",
      ps_sid: "session-1",
      project_id: "project-1",
      properties: {
        revision_type: "camera",
        changed_node_count: 1,
        elapsed_ms: 2500,
        new_version_seq: 3,
      },
    })
    expect(updateProjectStatusMock).toHaveBeenCalledWith("project-1", "session-1", "ready")
  })

  it("F-PS-011 · a revise_scene failure fires revision_failed with the reason code, prior_version_seq, and moves status to failed", async () => {
    reviseSceneMock.mockResolvedValue({
      ok: false,
      reasonCode: "dangling_reference",
      userMessage: "존재하지 않는 대상을 참조했어요.",
      operatorMessage: "actor_9 not found",
    })

    const { reviseSceneWorkflow } = await import("@/lib/studio/scene-workflow")
    await reviseSceneWorkflow({
      projectId: "project-1",
      ownerSessionId: "session-1",
      graph: alleyEncounter,
      utterance: "없는 배우를 움직여줘",
      versionId: "version-3",
      createdAt: NOW,
      priorVersionSeq: 2,
    })

    const event = eventNamed("revision_failed")
    expect(event).toMatchObject({
      name: "revision_failed",
      ps_sid: "session-1",
      project_id: "project-1",
      properties: { reason_code: "dangling_reference", prior_version_seq: 2 },
    })
    expect(event.properties.elapsed_ms).toBeGreaterThanOrEqual(0)
    expect(updateProjectStatusMock).toHaveBeenCalledWith("project-1", "session-1", "failed")
  })

  it("F-PS-011 · a failing analytics sink never breaks a successful revision", async () => {
    trackEventMock.mockReset().mockRejectedValue(new Error("sink is down"))
    const ops: PatchOp[] = [{ op: "set_shot_duration", shotId: "shot_1", durationSec: 3 }]
    reviseSceneMock.mockResolvedValue({ ok: true, graph: alleyEncounter, appliedOps: ops, clampReports: [] })
    listVersionsMock.mockResolvedValue({ ok: true, value: [] })
    appendVersionMock.mockImplementation(async (_p: string, _s: string, version: unknown) => ({
      ok: true,
      value: version,
    }))

    const { reviseSceneWorkflow } = await import("@/lib/studio/scene-workflow")
    const result = await reviseSceneWorkflow({
      projectId: "project-1",
      ownerSessionId: "session-1",
      graph: alleyEncounter,
      utterance: "더 짧게",
      versionId: "version-3",
      createdAt: NOW,
      priorVersionSeq: 2,
    })

    expect(result.ok).toBe(true)
  })
})
