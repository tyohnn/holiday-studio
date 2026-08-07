import { forwardRef } from "react"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { alleyEncounter } from "@previz/scene-graph/fixtures"

import { StudioShell } from "@/components/studio/studio-shell"
import type { SceneSource } from "@/lib/studio/scene-source"

// jsdom does not implement `matchMedia` — `useReducedMotion`
// (`components/studio/use-reduced-motion.ts`, read by `StudioReady`) uses
// it via `useSyncExternalStore`. Same polyfill `share-viewer-page.test.tsx`
// already carries for the same reason.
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

/**
 * F-PS-011 `preview_played` — fired from the Shot Timeline's
 * play/restart/scrub handlers, which live in `StudioShell` (the component
 * that owns the playback clock; `ShotTimeline` itself is a controlled
 * component with its own dedicated suite, `tests/shot-timeline.test.tsx`).
 *
 * `PreviewCanvasPanel` (real WebGL via `@react-three/fiber`) and
 * `AgentChatPanel` are stubbed out — this suite is only about the
 * transport-to-analytics wiring in `StudioReady`, not canvas rendering or
 * chat. `@/app/studio/[projectId]/actions` is stubbed too (Share/Restore
 * aren't exercised here) so mounting the tree never touches
 * `@previz/storage`.
 */

vi.mock("@/components/studio/preview-canvas-panel", () => ({
  PreviewCanvasPanel: forwardRef(function PreviewCanvasPanelStub(
    props: { onCanvasReady?: () => void },
    ref: React.Ref<{ requestExport: () => Promise<never> }>
  ) {
    if (typeof ref === "function") {
      ref({ requestExport: () => Promise.reject(new Error("not used in this suite")) })
    }
    return <div data-testid="preview-canvas-stub" />
  }),
}))

vi.mock("@/components/studio/agent-chat-panel", () => ({
  AgentChatPanel: () => <div data-testid="agent-chat-stub" />,
}))

vi.mock("@/app/studio/[projectId]/actions", () => ({
  restoreVersionAction: vi.fn(),
  createShareAction: vi.fn(),
  revokeShareAction: vi.fn(),
}))

const trackPreviewPlayedActionMock = vi.fn()
vi.mock("@/app/studio/[projectId]/analytics-actions", () => ({
  trackPreviewPlayedAction: (...args: unknown[]) => trackPreviewPlayedActionMock(...args),
  trackExportStartedAction: vi.fn(),
  trackExportSucceededAction: vi.fn(),
  trackExportFailedAction: vi.fn(),
}))

const STORED_SOURCE: SceneSource = {
  kind: "stored",
  graph: alleyEncounter,
  versions: [],
  latestVersionId: "version-1",
}

const FIXTURE_SOURCE: SceneSource = {
  kind: "fixture",
  graph: alleyEncounter,
}

describe("F-PS-011 · preview_played wiring (StudioShell)", () => {
  beforeEach(() => {
    trackPreviewPlayedActionMock.mockReset()
  })

  it("F-PS-011 · pressing play fires preview_played with action:play and the current shot index", async () => {
    const user = userEvent.setup()
    render(<StudioShell projectId="project-1" source={STORED_SOURCE} />)

    await user.click(screen.getByRole("button", { name: "재생" }))

    expect(trackPreviewPlayedActionMock).toHaveBeenCalledWith("project-1", "play", 0)
  })

  it("F-PS-011 · restart fires preview_played with action:restart and shot_index 0", async () => {
    const user = userEvent.setup()
    render(<StudioShell projectId="project-1" source={STORED_SOURCE} />)

    await user.click(screen.getByRole("button", { name: "처음부터 다시 재생" }))

    expect(trackPreviewPlayedActionMock).toHaveBeenCalledWith("project-1", "restart", 0)
  })

  it("F-PS-011 · scrubbing to a shot segment fires preview_played with action:scrub and the target shot's index", async () => {
    const user = userEvent.setup()
    render(<StudioShell projectId="project-1" source={STORED_SOURCE} />)

    const shotButtons = screen.getAllByRole("button", { name: /로 이동/ })
    // Jump to the last shot segment — its index is `shotButtons.length - 1`.
    const lastShotButton = shotButtons.at(-1)
    if (!lastShotButton) throw new Error("expected at least one shot segment button")
    await user.click(lastShotButton)

    expect(trackPreviewPlayedActionMock).toHaveBeenCalledWith(
      "project-1",
      "scrub",
      shotButtons.length - 1
    )
  })

  it("F-PS-011 · a read-only fixture scene never fires preview_played (no real project_id to attach it to)", async () => {
    const user = userEvent.setup()
    render(<StudioShell projectId="alley-encounter" source={FIXTURE_SOURCE} />)

    await user.click(screen.getByRole("button", { name: "재생" }))

    expect(trackPreviewPlayedActionMock).not.toHaveBeenCalled()
  })
})
