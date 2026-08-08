import { beforeEach, describe, expect, it, vi } from "vitest"

import { composeInitialState } from "@/lib/compose-state"

/**
 * `app/actions.ts`'s `createProjectFromPrompt` (F-PS-001/US-PS-001, plus
 * the G-9a duplicate-submission guard) called directly, with everything it
 * talks to mocked. This deliberately bypasses `ComposePanel` entirely —
 * `tests/compose-panel.test.tsx` already covers the *client-side* guard
 * (the keydown handler not re-submitting while `isPending`).
 *
 * The real cross-instance guarantee ("two concurrent calls for the same
 * session+prompt never produce two `projects` rows") now lives in
 * `@previz/storage` and is proven against a real local DB in
 * `packages/storage/tests/projects.test.ts`'s "G-9a DB-level idempotency
 * guard" suite — `createProjectMock` here is a mock, so it can't prove
 * that. What *this* file proves instead: (1) the in-process fast path
 * (`inFlightCreations`) still collapses same-process concurrent calls into
 * one `store.createProject` call and one shared redirect target, and (2)
 * `createProjectFromPrompt` correctly handles the store reporting
 * `status: "duplicate"` (the cross-instance case the fast path misses) by
 * redirecting into the existing project instead of starting a second
 * workflow run.
 */

const createProjectMock = vi.fn()
vi.mock("@previz/storage", () => ({
  createProjectStoreFromEnv: vi.fn(() => ({
    createProject: (...args: unknown[]) => createProjectMock(...args),
  })),
}))

const startMock = vi.fn()
vi.mock("workflow/api", () => ({
  start: (...args: unknown[]) => startMock(...args),
}))

const redirectMock = vi.fn((url: string) => {
  throw new Error(`REDIRECT:${url}`)
})
vi.mock("next/navigation", () => ({
  redirect: (url: string) => redirectMock(url),
}))

const requireSessionIdMock = vi.fn()
vi.mock("@/lib/session", () => ({
  requireSessionId: () => requireSessionIdMock(),
}))

const trackEventMock = vi.fn()
vi.mock("@/lib/analytics/track", () => ({
  trackEvent: (...args: unknown[]) => trackEventMock(...args),
}))

function formDataWith(prompt: string): FormData {
  const formData = new FormData()
  formData.set("prompt", prompt)
  return formData
}

async function redirectUrlOf(promise: Promise<unknown>): Promise<string> {
  try {
    await promise
    throw new Error("expected createProjectFromPrompt to redirect (throw), but it returned normally")
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    if (!message.startsWith("REDIRECT:")) throw error
    return message.slice("REDIRECT:".length)
  }
}

describe("G-9a · app/actions.ts createProjectFromPrompt — duplicate-submission guard", () => {
  beforeEach(() => {
    createProjectMock.mockReset()
    startMock.mockReset()
    redirectMock.mockClear()
    requireSessionIdMock.mockReset()
    requireSessionIdMock.mockResolvedValue("session-1")
    trackEventMock.mockReset().mockResolvedValue(undefined)

    // Each call gets a distinct id — lets assertions tell "one project
    // shared by both callers" apart from "two projects, one per caller".
    // `status: "created"` matches what the real store reports for the
    // (only) call that reaches it on the in-process fast path — see the
    // dedicated "cross-instance duplicate" test below for the
    // `status: "duplicate"` case.
    let projectSeq = 0
    createProjectMock.mockImplementation(async () => {
      projectSeq += 1
      return { ok: true, value: { status: "created", project: { id: `project-${projectSeq}` } } }
    })
    let runSeq = 0
    startMock.mockImplementation(async () => {
      runSeq += 1
      return { runId: `run-${runSeq}` }
    })
  })

  it("G-9a · two concurrent submissions of the same (session, prompt) create exactly one project", async () => {
    const { createProjectFromPrompt } = await import("@/app/actions")

    const first = createProjectFromPrompt(composeInitialState, formDataWith("비 오는 골목"))
    const second = createProjectFromPrompt(composeInitialState, formDataWith("비 오는 골목"))

    const [firstUrl, secondUrl] = await Promise.all([
      redirectUrlOf(first),
      redirectUrlOf(second),
    ])

    expect(createProjectMock).toHaveBeenCalledTimes(1)
    expect(startMock).toHaveBeenCalledTimes(1)
    // Both callers land on the exact same project — neither silently
    // dropped, neither given a project of its own.
    expect(firstUrl).toBe(secondUrl)
    expect(firstUrl).toMatch(/^\/studio\/project-1\?runId=/)
  })

  it("G-9a · a different prompt from the same session is NOT deduped — it's a separate, legitimate submission", async () => {
    const { createProjectFromPrompt } = await import("@/app/actions")

    const first = createProjectFromPrompt(composeInitialState, formDataWith("프롬프트 A"))
    const second = createProjectFromPrompt(composeInitialState, formDataWith("프롬프트 B"))

    const [firstUrl, secondUrl] = await Promise.all([
      redirectUrlOf(first),
      redirectUrlOf(second),
    ])

    expect(createProjectMock).toHaveBeenCalledTimes(2)
    expect(firstUrl).not.toBe(secondUrl)
  })

  it("G-9a · the same (session, prompt) submitted again AFTER the first one has already finished creates a new project — the guard only covers in-flight overlap, not resubmission", async () => {
    const { createProjectFromPrompt } = await import("@/app/actions")

    const firstUrl = await redirectUrlOf(
      createProjectFromPrompt(composeInitialState, formDataWith("같은 프롬프트"))
    )
    const secondUrl = await redirectUrlOf(
      createProjectFromPrompt(composeInitialState, formDataWith("같은 프롬프트"))
    )

    expect(createProjectMock).toHaveBeenCalledTimes(2)
    expect(firstUrl).not.toBe(secondUrl)
  })

  it("G-9a · a DB-level status: \"duplicate\" (the cross-instance race the in-process fast path can't see) redirects into the existing project without starting a second workflow run", async () => {
    // Simulates two different server instances: this process's
    // `inFlightCreations` map never saw a first call for this
    // (session, prompt) pair (it's empty), but `@previz/storage`'s
    // DB-level idempotency guard (packages/storage/src/project-store.ts)
    // did — some other instance already turned it into a project.
    createProjectMock.mockResolvedValue({
      ok: true,
      value: { status: "duplicate", project: { id: "project-from-other-instance" } },
    })
    const { createProjectFromPrompt } = await import("@/app/actions")

    const url = await redirectUrlOf(
      createProjectFromPrompt(composeInitialState, formDataWith("다른 인스턴스에서 이미 생성됨"))
    )

    expect(createProjectMock).toHaveBeenCalledTimes(1)
    // No second workflow run for a project someone else's request is
    // already generating.
    expect(startMock).not.toHaveBeenCalled()
    // Redirects straight into the existing project, with no `runId` —
    // `/studio/[projectId]` treats it as optional and falls back to the
    // project's already-stored scene state (see app/actions.ts).
    expect(url).toBe("/studio/project-from-other-instance")
  })
})

describe("F-PS-011 · app/actions.ts createProjectFromPrompt — compose_submitted", () => {
  beforeEach(() => {
    createProjectMock.mockReset()
    startMock.mockReset()
    redirectMock.mockClear()
    requireSessionIdMock.mockReset()
    requireSessionIdMock.mockResolvedValue("session-1")
    trackEventMock.mockReset().mockResolvedValue(undefined)

    createProjectMock.mockResolvedValue({
      ok: true,
      value: { status: "created", project: { id: "project-1" } },
    })
    startMock.mockResolvedValue({ runId: "run-1" })
  })

  it("F-PS-011 · fires compose_submitted with the real prompt length after project creation, before redirecting", async () => {
    const { createProjectFromPrompt } = await import("@/app/actions")

    await redirectUrlOf(
      createProjectFromPrompt(composeInitialState, formDataWith("비 오는 골목, 8초"))
    )

    expect(trackEventMock).toHaveBeenCalledTimes(1)
    expect(trackEventMock).toHaveBeenCalledWith({
      name: "compose_submitted",
      ps_sid: "session-1",
      project_id: "project-1",
      properties: {
        prompt_length: "비 오는 골목, 8초".length,
        duration_s: 8,
        mood_provided: false,
      },
    })
  })

  it("F-PS-011 · a failing analytics call never breaks the compose submission — it still redirects into Studio", async () => {
    trackEventMock.mockReset().mockRejectedValue(new Error("sink is down"))
    const { createProjectFromPrompt } = await import("@/app/actions")

    const url = await redirectUrlOf(
      createProjectFromPrompt(composeInitialState, formDataWith("실패해도 제출은 성공"))
    )

    expect(url).toMatch(/^\/studio\/project-1\?runId=run-1$/)
  })
})
