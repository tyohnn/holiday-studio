/** Component test for the Share Viewer route (`/s/[token]`, F-PS-009 / PG-PS-004). */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import "@testing-library/jest-dom/vitest"
import { alleyEncounter } from "@previz/scene-graph/fixtures"

const resolveShareMock = vi.fn()

vi.mock("@previz/storage", () => ({
  createProjectStoreFromEnv: () => ({ resolveShare: resolveShareMock }),
  // `@/lib/session`'s `readSessionId` (called for F-PS-011's `share_viewed`
  // below) validates the cookie value through this — a permissive stand-in
  // is enough here since this suite only cares whether *a* session id was
  // read, not the real base64url shape check.
  isValidSessionId: (value: string) => typeof value === "string" && value.length > 0,
}))

// F-PS-011 `share_viewed`: the page reads the visitor's `ps_sid` via
// `next/headers`'s `cookies()` (`@/lib/session`'s `readSessionId`), same
// fake surface `tests/session.test.ts` uses rather than a real Next.js
// request context.
const cookiesMock = vi.fn()
vi.mock("next/headers", () => ({
  cookies: () => cookiesMock(),
}))

const trackEventMock = vi.fn()
vi.mock("@/lib/analytics/track", () => ({
  trackEvent: (...args: unknown[]) => trackEventMock(...args),
}))

function cookieStore(ps_sid?: string) {
  return {
    get(name: string) {
      if (name === "ps_sid" && ps_sid) return { name, value: ps_sid }
      return undefined
    },
  }
}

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
  beforeEach(() => {
    resolveShareMock.mockReset()
    cookiesMock.mockReset()
    trackEventMock.mockReset().mockResolvedValue(undefined)
  })

  it("F-PS-009 · an invalid/revoked/unknown token renders the safe error state, never the player", async () => {
    resolveShareMock.mockResolvedValue({ ok: true, value: null })
    cookiesMock.mockResolvedValue(cookieStore("visitor-session"))
    const { default: ShareViewerPage } = await import("@/app/s/[token]/page")

    const element = await ShareViewerPage({ params: Promise.resolve({ token: "not-a-real-token" }) })
    render(element)

    expect(screen.getByText("이 링크는 더 이상 유효하지 않아요")).toBeInTheDocument()
    // Never a player, never a title pulled from a resolved share.
    expect(screen.queryByRole("img")).not.toBeInTheDocument()
    // No resolved share to attach a `share_viewed` event to.
    expect(trackEventMock).not.toHaveBeenCalled()
  })

  it("F-PS-009 / F-PS-011 · a live token renders the read-only player with the project title, no edit affordances, and fires share_viewed with a hashed token (never the raw token)", async () => {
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
    cookiesMock.mockResolvedValue(cookieStore("visitor-session"))
    const { default: ShareViewerPage } = await import("@/app/s/[token]/page")

    const element = await ShareViewerPage({ params: Promise.resolve({ token: "a-real-token" }) })
    render(element)

    expect(screen.getByText("골목에서 마주친 인사")).toBeInTheDocument()
    // F-PS-009 데이터 규칙 / task instruction: no prompt text, no edit UI.
    expect(screen.queryByText(/이 프롬프트는 절대/)).not.toBeInTheDocument()
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /보내기|삭제|되돌|복원/ })).not.toBeInTheDocument()

    expect(trackEventMock).toHaveBeenCalledTimes(1)
    const call = trackEventMock.mock.calls[0]
    if (!call) throw new Error("expected trackEvent to have been called")
    const event = call[0]
    expect(event.name).toBe("share_viewed")
    expect(event.ps_sid).toBe("visitor-session")
    expect(event.project_id).toBe("project-1")
    // sha256("a-real-token") — never the raw token itself.
    expect(event.properties.share_id_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(event.properties.share_id_hash).not.toBe("a-real-token")
  })

  it("F-PS-011 · no ps_sid cookie yet ⇒ share_viewed is skipped rather than emitted with an empty id", async () => {
    resolveShareMock.mockResolvedValue({
      ok: true,
      value: {
        project: { id: "project-1", title: "골목에서 마주친 인사" },
        version: {
          id: "version-1",
          projectId: "project-1",
          seq: 1,
          graph: alleyEncounter,
          origin: { kind: "generate", prompt: "숨겨야 하는 프롬프트" },
          clampReports: [],
          createdAt: "2026-08-06T00:00:00.000Z",
        },
      },
    })
    cookiesMock.mockResolvedValue(cookieStore(undefined))
    const { default: ShareViewerPage } = await import("@/app/s/[token]/page")

    const element = await ShareViewerPage({ params: Promise.resolve({ token: "a-real-token" }) })
    render(element)

    expect(screen.getByText("골목에서 마주친 인사")).toBeInTheDocument()
    expect(trackEventMock).not.toHaveBeenCalled()
  })
})
