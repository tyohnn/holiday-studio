import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import { setupUser } from "./setup/user-event"

import { EXAMPLE_PROMPTS } from "@/lib/example-prompts"

/**
 * `ComposePanel` (F-PS-001 / US-PS-001, and the G-9a double-submit fix)
 * binds directly to the real Server Action, `createProjectFromPrompt`
 * (`@/app/actions`) — that's deliberate, not an oversight: the empty/
 * whitespace-rejection path this suite exercises IS that action's real
 * validation logic (`app/actions.ts`'s `MIN_PROMPT_LENGTH` check), and
 * mocking the action away would just be re-testing a fake. Only the
 * modules *below* the action — the ones that would reach a real database,
 * a real durable-workflow queue, or a real cookie jar — are mocked:
 * `@previz/storage` (also refuses to load into a browser-like global at
 * all, see its `server-only-guard.ts` — jsdom defines `window`, so leaving
 * it unmocked would throw at import time here regardless of which test
 * path runs), `workflow/api`, `next/navigation`'s `redirect`, and
 * `@/lib/session`. `@/lib/analytics/track` joins that list for the same
 * reason as `@previz/storage`: it imports `@previz/analytics`, which has
 * an identical `server-only-guard.ts`.
 */

const createProjectMock = vi.fn()
vi.mock("@previz/storage", () => ({
  createProjectStoreFromEnv: vi.fn(() => ({
    createProject: (...args: unknown[]) => createProjectMock(...args),
  })),
}))

const trackEventMock = vi.fn()
vi.mock("@/lib/analytics/track", () => ({
  trackEvent: (...args: unknown[]) => trackEventMock(...args),
}))

const startMock = vi.fn()
vi.mock("workflow/api", () => ({
  start: (...args: unknown[]) => startMock(...args),
}))

/**
 * `@/lib/studio/scene-workflow` sits below the action too — it is the durable
 * workflow the action *starts*, and the validation paths this suite exercises
 * (empty / whitespace-only submits) never reach it. Mocking it is the same
 * policy as the mocks above, applied to the one module the policy had missed.
 *
 * It also matters for cost: unmocked, this import pulls `@previz/agent` and
 * its whole tool/zod/scene-graph subtree into every render in this file.
 * Measured after the agentic loop landed, that pushed the file from 1.23s to
 * 1.65s of test time in isolation and made it exceed Vitest's 5s default
 * under full-suite parallel load (6/6 runs failed with "Test timed out in
 * 5000ms"). Cutting a subtree the tests never exercise removes real work,
 * rather than hiding the slowness behind a larger timeout.
 */
vi.mock("@/lib/studio/scene-workflow", () => ({
  generateSceneWorkflow: vi.fn(),
  reviseSceneWorkflow: vi.fn(),
}))

const redirectMock = vi.fn((url: string) => {
  // Mirrors `next/navigation`'s real behavior close enough for this
  // suite's purposes: `redirect()` doesn't return, it always throws.
  throw new Error(`REDIRECT:${url}`)
})
vi.mock("next/navigation", () => ({
  redirect: (url: string) => redirectMock(url),
}))

const requireSessionIdMock = vi.fn()
vi.mock("@/lib/session", () => ({
  requireSessionId: () => requireSessionIdMock(),
}))

describe("F-PS-001 / US-PS-001 · Compose", () => {
  beforeEach(() => {
    createProjectMock.mockReset()
    startMock.mockReset()
    redirectMock.mockClear()
    requireSessionIdMock.mockReset()
    requireSessionIdMock.mockResolvedValue("session-1")
    trackEventMock.mockReset().mockResolvedValue(undefined)
  })

  it("F-PS-001 · an empty submit is rejected inline with a message and a usable example, and never reaches storage", async () => {
    const { ComposePanel } = await import("@/components/compose/compose-panel")
    const user = setupUser()
    render(<ComposePanel />)

    await user.click(screen.getByRole("button", { name: /생성하기/ }))

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("장면 설명을 입력해 주세요")
    expect(alert).toHaveTextContent("예시:")
    expect(createProjectMock).not.toHaveBeenCalled()
    expect(requireSessionIdMock).not.toHaveBeenCalled()

    // The alert's own "이 예시 써보기" link fills the textarea with the
    // exact example quoted in the error message, and does not itself submit.
    await user.click(screen.getByRole("button", { name: "이 예시 써보기" }))

    const textarea = screen.getByRole("textbox", { name: "장면 설명" })
    expect(textarea).not.toHaveValue("")
    expect(textarea).toHaveFocus()
    expect(createProjectMock).not.toHaveBeenCalled()
  })

  it("F-PS-001 · a whitespace-only submit is rejected the same as an empty one", async () => {
    const { ComposePanel } = await import("@/components/compose/compose-panel")
    const user = setupUser()
    render(<ComposePanel />)

    const textarea = screen.getByRole("textbox", { name: "장면 설명" })
    await user.type(textarea, "   {enter}   ")
    await user.click(screen.getByRole("button", { name: /생성하기/ }))

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent("장면 설명을 입력해 주세요")
    expect(createProjectMock).not.toHaveBeenCalled()
  })

  it("F-PS-001 · an example chip fills the textarea without auto-submitting", async () => {
    const { ComposePanel } = await import("@/components/compose/compose-panel")
    const user = setupUser()
    render(<ComposePanel />)

    const firstExample = EXAMPLE_PROMPTS[0]!
    await user.click(screen.getByRole("button", { name: firstExample.label }))

    const textarea = screen.getByRole("textbox", {
      name: "장면 설명",
    }) as HTMLTextAreaElement
    expect(textarea.value).toBe(firstExample.text)
    expect(textarea).toHaveFocus()
    expect(createProjectMock).not.toHaveBeenCalled()
    expect(requireSessionIdMock).not.toHaveBeenCalled()
  })

  it("F-PS-001 · the primary submit control is keyboard-reachable and keyboard-activatable", async () => {
    const { ComposePanel } = await import("@/components/compose/compose-panel")
    const user = setupUser()
    render(<ComposePanel />)

    const submitButton = screen.getByRole("button", { name: /생성하기/ })
    expect(submitButton).not.toHaveAttribute("tabindex", "-1")
    submitButton.focus()
    expect(submitButton).toHaveFocus()

    // Activate with the keyboard, not a click — an empty textarea makes
    // this a validation round-trip, which also confirms the button's
    // Enter/Space activation actually reaches the form's real submit path.
    await user.keyboard("{Enter}")

    expect(await screen.findByRole("alert")).toBeInTheDocument()
  })

  it("G-9a · ⌘/Ctrl+Enter does not double-submit while a submission is already pending", async () => {
    let resolveSession: (id: string) => void = () => {}
    requireSessionIdMock.mockImplementation(
      () =>
        new Promise<string>((resolve) => {
          resolveSession = resolve
        })
    )
    // Resolves the flow to the plain "storage failed" return path (no
    // `redirect()` call to worry about unwinding in a test) — this test
    // only cares how many times the submission *started*, via how many
    // times `createProject` (and `requireSessionId` before it) got called.
    createProjectMock.mockResolvedValue({
      ok: false,
      error: { kind: "db_error", op: "createProject", message: "boom" },
    })

    const { ComposePanel } = await import("@/components/compose/compose-panel")
    const user = setupUser()
    render(<ComposePanel />)

    const textarea = screen.getByRole("textbox", { name: "장면 설명" })
    await user.type(textarea, "비 오는 골목에서 두 사람이 마주친다")

    const submitButton = screen.getByRole("button", { name: /생성하기/ })

    // First ⌘+Enter starts the real submission — it blocks on
    // `requireSessionId()`, which this test controls, so it stays
    // "in flight" until `resolveSession` is called below.
    await user.keyboard("{Meta>}{Enter}{/Meta}")
    await waitFor(() => expect(submitButton).toBeDisabled())
    expect(requireSessionIdMock).toHaveBeenCalledTimes(1)

    // A second ⌘+Enter while the button is disabled/pending must be a
    // no-op — before the fix, `compose-panel.tsx`'s keydown handler called
    // `form.requestSubmit()` unconditionally, so this used to start a
    // second `createProjectFromPrompt` run (and, without a server-side
    // guard too, would have created a second project).
    await user.keyboard("{Meta>}{Enter}{/Meta}")
    expect(requireSessionIdMock).toHaveBeenCalledTimes(1)

    resolveSession("session-1")
    await waitFor(() => expect(createProjectMock).toHaveBeenCalledTimes(1))
    expect(requireSessionIdMock).toHaveBeenCalledTimes(1)
  })
})
