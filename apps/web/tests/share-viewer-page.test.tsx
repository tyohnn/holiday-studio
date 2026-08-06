/** Component test for the Share Viewer route (`/s/[token]`, F-PS-009 / PG-PS-004). */

import { beforeAll, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import "@testing-library/jest-dom/vitest"
import { alleyEncounter } from "@previz/scene-graph/fixtures"

const resolveShareMock = vi.fn()

vi.mock("@previz/storage", () => ({
  createProjectStoreFromEnv: () => ({ resolveShare: resolveShareMock }),
}))

// jsdom does not implement `matchMedia` — `useReducedMotion`
// (`components/studio/use-reduced-motion.ts`, reused by `SharePlayer`)
// reads it via `useSyncExternalStore`. Polyfilled locally rather than in a
// shared setup file, which is outside this task's allowed scope.
beforeAll(() => {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }),
  })
})

describe("F-PS-009 · Share Viewer page", () => {
  it("F-PS-009 · an invalid/revoked/unknown token renders the safe error state, never the player", async () => {
    resolveShareMock.mockResolvedValue({ ok: true, value: null })
    const { default: ShareViewerPage } = await import("@/app/s/[token]/page")

    const element = await ShareViewerPage({ params: Promise.resolve({ token: "not-a-real-token" }) })
    render(element)

    expect(screen.getByText("이 링크는 더 이상 유효하지 않아요")).toBeInTheDocument()
    // Never a player, never a title pulled from a resolved share.
    expect(screen.queryByRole("img")).not.toBeInTheDocument()
  })

  it("F-PS-009 · a live token renders the read-only player with the project title, no edit affordances", async () => {
    resolveShareMock.mockResolvedValue({
      ok: true,
      value: {
        project: { id: "project-1", title: "골목에서 마주친 인사" },
        version: {
          id: "version-1",
          projectId: "project-1",
          seq: 1,
          graph: alleyEncounter,
          origin: { kind: "generate", prompt: "이 프롬프트는 절대 화면에 보이면 안 된다" },
          clampReports: [],
          createdAt: "2026-08-06T00:00:00.000Z",
        },
      },
    })
    const { default: ShareViewerPage } = await import("@/app/s/[token]/page")

    const element = await ShareViewerPage({ params: Promise.resolve({ token: "a-real-token" }) })
    render(element)

    expect(screen.getByText("골목에서 마주친 인사")).toBeInTheDocument()
    // F-PS-009 데이터 규칙 / task instruction: no prompt text, no edit UI.
    expect(screen.queryByText(/이 프롬프트는 절대/)).not.toBeInTheDocument()
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /보내기|삭제|되돌|복원/ })).not.toBeInTheDocument()
  })
})
