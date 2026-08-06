/** Component test for `ProjectCard` (F-PS-010 / PG-PS-003). */

import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import "@testing-library/jest-dom/vitest"
import { alleyEncounter } from "@previz/scene-graph/fixtures"
import type { Project } from "@previz/storage"

// `DeleteProjectDialog` imports `deleteProjectAction` from
// `@/app/works/actions`, a `"use server"` module that imports
// `@previz/storage` at runtime — which throws by design outside a server
// context (`packages/storage/src/server-only-guard.ts`, `typeof window !==
// "undefined"`). Real Next.js elides `"use server"` bodies from the client
// bundle via its RSC transform; plain vitest doesn't, so this stubs the
// same seam `tests/share-viewer-page.test.tsx` and `scene-source.test.ts`
// already mock at their own module boundaries.
vi.mock("@/app/works/actions", () => ({
  deleteProjectAction: vi.fn(),
}))

import { ProjectCard } from "@/components/works/project-card"

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: "project-1",
    ownerSessionId: "session-1",
    title: "골목에서 마주친 인사",
    sourcePrompt: "골목에서 두 사람이 마주치는 장면",
    status: "ready",
    createdAt: "2026-08-01T00:00:00.000Z",
    updatedAt: "2026-08-01T00:00:00.000Z",
    ...overrides,
  }
}

describe("F-PS-010 · ProjectCard", () => {
  it("F-PS-010 · shows the project title, a status badge, and links to its Studio route", () => {
    render(<ProjectCard project={makeProject()} graph={alleyEncounter} />)

    expect(screen.getByText("골목에서 마주친 인사")).toBeInTheDocument()
    expect(screen.getByText("준비 완료")).toBeInTheDocument()

    const links = screen.getAllByRole("link", { name: /골목에서 마주친 인사|미리보기/ })
    expect(links.some((link) => link.getAttribute("href") === "/studio/project-1")).toBe(true)
  })

  it("F-PS-010 · draft/failed status renders distinct labels from ready", () => {
    const { rerender } = render(
      <ProjectCard project={makeProject({ status: "draft" })} graph={null} />
    )
    expect(screen.getByText("초안")).toBeInTheDocument()
    expect(screen.getByText("생성 준비 중…")).toBeInTheDocument()

    rerender(<ProjectCard project={makeProject({ status: "failed" })} graph={null} />)
    expect(screen.getByText("생성 실패")).toBeInTheDocument()
  })

  it("F-PS-010 · exposes a labeled delete affordance scoped to this project's title (US-PS-010 삭제 전 확인)", () => {
    render(<ProjectCard project={makeProject()} graph={alleyEncounter} />)
    expect(
      screen.getByRole("button", { name: "골목에서 마주친 인사 삭제" })
    ).toBeInTheDocument()
  })
})
