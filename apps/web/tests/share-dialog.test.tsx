import { describe, expect, it, vi, beforeEach } from "vitest"
import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"

import { ShareDialog } from "@/components/studio/share-dialog"

/**
 * F-PS-009 / US-PS-009 · Unlisted Share dialog. Mocks the two Server
 * Actions (`@/app/studio/[projectId]/actions`'s `createShareAction`/
 * `revokeShareAction`) — those already have their own storage-layer
 * coverage via `@previz/storage`'s integration tests; this suite is only
 * about what the dialog does with their result: D-01's "sharing is an
 * explicit action" (nothing is shared just by opening the dialog), showing
 * the unlisted URL with copy-to-clipboard, and offering revoke — and that
 * neither the owner session id nor a raw storage reason code ever reaches
 * the DOM.
 */

const createShareActionMock = vi.fn()
const revokeShareActionMock = vi.fn()
vi.mock("@/app/studio/[projectId]/actions", () => ({
  createShareAction: (...args: unknown[]) => createShareActionMock(...args),
  revokeShareAction: (...args: unknown[]) => revokeShareActionMock(...args),
}))

beforeEach(() => {
  createShareActionMock.mockReset()
  revokeShareActionMock.mockReset()
})

describe("F-PS-009 · Share dialog", () => {
  it("F-PS-009 · 데모 씬(readOnly)이거나 저장된 버전이 없으면 트리거가 비활성화된다 — 공유는 명시적 행동이다 (D-01)", () => {
    render(<ShareDialog projectId="p1" latestVersionId="v1" readOnly={true} />)
    expect(screen.getByRole("button", { name: /링크 공유/ })).toBeDisabled()
    expect(createShareActionMock).not.toHaveBeenCalled()
  })

  it("F-PS-009 · latestVersionId가 없으면(생성 중) 트리거가 비활성화된다", () => {
    render(<ShareDialog projectId="p1" latestVersionId={null} readOnly={false} />)
    expect(screen.getByRole("button", { name: /링크 공유/ })).toBeDisabled()
  })

  it("F-PS-009 · 다이얼로그를 여는 것만으로는 아무것도 공유되지 않는다 — 명시적 클릭 후에만 createShareAction이 호출된다", async () => {
    createShareActionMock.mockResolvedValue({ ok: true, token: "tok_abc123" })
    const user = userEvent.setup()
    render(<ShareDialog projectId="p1" latestVersionId="v1" readOnly={false} />)

    await user.click(screen.getByRole("button", { name: /링크 공유/ }))
    expect(await screen.findByText("아직 공유 링크가 없어요.")).toBeInTheDocument()
    expect(createShareActionMock).not.toHaveBeenCalled()

    await user.click(screen.getByRole("button", { name: "공유 링크 만들기" }))

    await waitFor(() => expect(createShareActionMock).toHaveBeenCalledWith("p1", "v1"))
    expect(await screen.findByText(/\/s\/tok_abc123$/)).toBeInTheDocument()
  })

  it("F-PS-009 · 생성된 링크는 /s/[token] 형태이고 복사 버튼이 동작한다", async () => {
    createShareActionMock.mockResolvedValue({ ok: true, token: "tok_xyz" })
    const user = userEvent.setup()
    // `userEvent.setup()` installs its own `navigator.clipboard` stub (for
    // its own `user.copy()`/`.paste()` APIs) — a *new* stub object per
    // `setup()` call — so the spy has to attach to *that* object, after
    // `setup()` has run, not to a mock assigned beforehand (which setup()
    // would just overwrite).
    const writeTextSpy = vi
      .spyOn(navigator.clipboard, "writeText")
      .mockResolvedValue(undefined)
    render(<ShareDialog projectId="p1" latestVersionId="v1" readOnly={false} />)

    await user.click(screen.getByRole("button", { name: /링크 공유/ }))
    await user.click(screen.getByRole("button", { name: "공유 링크 만들기" }))

    const urlText = await screen.findByText(/\/s\/tok_xyz$/)
    expect(urlText.textContent).toMatch(/^https?:\/\/.*\/s\/tok_xyz$/)

    await user.click(screen.getByRole("button", { name: "링크 복사" }))
    expect(writeTextSpy).toHaveBeenCalledWith(urlText.textContent)
  })

  it("F-PS-009 · 링크를 비활성화하면 revokeShareAction이 호출되고 private 상태로 돌아간다", async () => {
    createShareActionMock.mockResolvedValue({ ok: true, token: "tok_revoke_me" })
    revokeShareActionMock.mockResolvedValue({ ok: true })
    const user = userEvent.setup()
    render(<ShareDialog projectId="p1" latestVersionId="v1" readOnly={false} />)

    await user.click(screen.getByRole("button", { name: /링크 공유/ }))
    await user.click(screen.getByRole("button", { name: "공유 링크 만들기" }))
    await screen.findByText(/\/s\/tok_revoke_me$/)

    await user.click(screen.getByRole("button", { name: "링크 비활성화" }))

    await waitFor(() =>
      expect(revokeShareActionMock).toHaveBeenCalledWith("tok_revoke_me", "p1")
    )
    expect(await screen.findByText("아직 공유 링크가 없어요.")).toBeInTheDocument()
  })

  it("F-PS-009 · 실패해도 owner session id나 원본 storage reason code를 노출하지 않는다 — 사용자 메시지만 보인다", async () => {
    createShareActionMock.mockResolvedValue({
      ok: false,
      message: "공유 링크를 만들지 못했어요. 잠시 후 다시 시도해 주세요.",
    })
    const user = userEvent.setup()
    render(<ShareDialog projectId="p1" latestVersionId="v1" readOnly={false} />)

    await user.click(screen.getByRole("button", { name: /링크 공유/ }))
    await user.click(screen.getByRole("button", { name: "공유 링크 만들기" }))

    expect(
      await screen.findByText("공유 링크를 만들지 못했어요. 잠시 후 다시 시도해 주세요.")
    ).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/ps_sid|session|not_found|db_error/i)
  })
})
