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
 * without `ANTHROPIC_API_KEY` (see the implementation report).
 */

const planSceneMock = vi.fn()
const reviseSceneMock = vi.fn()
vi.mock("@previz/agent", () => ({
  planScene: (input: unknown) => planSceneMock(input),
  reviseScene: (input: unknown) => reviseSceneMock(input),
}))

const getWritableMock = vi.fn(() => ({ __fakeWritable: true }))
vi.mock("workflow", () => ({
  getWritable: () => getWritableMock(),
}))

const listVersionsMock = vi.fn()
const appendVersionMock = vi.fn()
vi.mock("@previz/storage", () => ({
  createProjectStoreFromEnv: () => ({
    listVersions: listVersionsMock,
    appendVersion: appendVersionMock,
  }),
}))

const NOW = "2026-08-06T00:00:00.000Z"

describe("04-agent.md §5 · generateSceneWorkflow", () => {
  beforeEach(() => {
    planSceneMock.mockReset()
    listVersionsMock.mockReset()
    appendVersionMock.mockReset()
    getWritableMock.mockClear()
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

describe("F-PS-005 · reviseSceneWorkflow", () => {
  beforeEach(() => {
    reviseSceneMock.mockReset()
    listVersionsMock.mockReset()
    appendVersionMock.mockReset()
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
