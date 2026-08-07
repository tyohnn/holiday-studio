import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { alleyEncounter } from "@previz/scene-graph/fixtures"

import { StudioActions } from "@/components/studio/studio-actions"

/**
 * PG-PS-002's Actions area — the entry point `docs/audit/00-summary.md`
 * §G-2/§G-3 flags as entirely missing from `studio-shell.tsx` before this
 * task. This suite only covers what's specific to *this* component: that
 * both controls are present, keyboard-reachable with focus that's actually
 * visible (not `outline: none` with nothing standing in), and that the
 * contextual captions match the disabled reasons — `ExportDialog`'s own
 * state machine and `ShareDialog`'s own create/revoke flow have their own
 * dedicated suites (`export-dialog.test.tsx`, `share-dialog.test.tsx`).
 */

vi.mock("@/app/studio/[projectId]/actions", () => ({
  createShareAction: vi.fn(),
  revokeShareAction: vi.fn(),
}))

// `ExportDialog` (rendered inside `StudioActions`) now calls into F-PS-011's
// export-analytics Server Actions, which import `@previz/storage` — that
// package refuses to load into a browser-like global (jsdom defines
// `window`), so this needs the same treatment as the mock above.
vi.mock("@/app/studio/[projectId]/analytics-actions", () => ({
  trackExportStartedAction: vi.fn(),
  trackExportSucceededAction: vi.fn(),
  trackExportFailedAction: vi.fn(),
  trackPreviewPlayedAction: vi.fn(),
}))

const graph = alleyEncounter

describe("PG-PS-002 · Studio Actions", () => {
  it("F-PS-008 / F-PS-009 · Export와 Share 진입점이 모두 존재하고 키보드로 접근 가능하다 (Tab 순서, 포커스 표시)", () => {
    render(
      <StudioActions
        projectId="p1"
        graph={graph}
        latestVersionId="v1"
        readOnly={false}
        canvasReady={true}
        requestExport={vi.fn()}
      />
    )

    const exportButton = screen.getByRole("button", { name: /MP4로 내보내기/ })
    const shareButton = screen.getByRole("button", { name: /링크 공유/ })

    expect(exportButton).not.toHaveAttribute("tabindex", "-1")
    expect(shareButton).not.toHaveAttribute("tabindex", "-1")

    exportButton.focus()
    expect(exportButton).toHaveFocus()
    // The shared `Button` primitive's focus-visible ring class
    // (`focus-visible:ring-3 focus-visible:ring-ring/30`) is present on
    // every button this bar renders — not overridden into invisibility here.
    expect(exportButton.className).toMatch(/focus-visible:ring-3/)
    expect(shareButton.className).toMatch(/focus-visible:ring-3/)
  })

  it("F-PS-008 · 캔버스가 준비되지 않으면 그 이유를 캡션으로 알려준다", () => {
    render(
      <StudioActions
        projectId="p1"
        graph={graph}
        latestVersionId="v1"
        readOnly={false}
        canvasReady={false}
        requestExport={vi.fn()}
      />
    )
    expect(
      screen.getByText("미리보기가 준비되면 내보내기를 시작할 수 있어요.")
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /MP4로 내보내기/ })).toBeDisabled()
  })

  it("F-PS-009 · 데모(fixture) 씬에서는 공유 불가 이유를 캡션으로 알려준다", () => {
    render(
      <StudioActions
        projectId="alley-encounter"
        graph={graph}
        latestVersionId={null}
        readOnly={true}
        canvasReady={true}
        requestExport={vi.fn()}
      />
    )
    expect(screen.getByText("데모 씬은 공유를 지원하지 않아요.")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: /링크 공유/ })).toBeDisabled()
    // Export still works for fixtures — it only ever reads `graph` client-side.
    expect(screen.getByRole("button", { name: /MP4로 내보내기/ })).not.toBeDisabled()
  })
})
