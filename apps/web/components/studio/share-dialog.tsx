"use client"

/**
 * Unlisted Share (F-PS-009 / US-PS-009), opened from the Studio Actions
 * area. D-01: a project is private by default — this dialog is the one
 * explicit action that creates a read-only, unguessable `/s/[token]` link
 * for the *current* version (`createShareAction`, `@/app/studio/[projectId]
 * /actions`), and the one place that can revoke it again.
 *
 * `@previz/storage`'s `ProjectStore` has no "list shares for a project"
 * method (`packages/storage/src/types.ts`) — only `createShare`/
 * `revokeShare`/`resolveShare`. So this dialog cannot ask on mount "does a
 * share already exist for this version?"; it only knows about a token it
 * created (or revoked) in the current session. A page reload with an
 * already-shared project will show "아직 공유 링크가 없어요" even though a
 * live token exists server-side — noted in the implementation report as a
 * `@previz/storage` gap, not fixed here (out of scope: `packages/**` is off
 * limits for this task).
 */

import { useState } from "react"
import {
  IconAlertTriangle,
  IconCheck,
  IconCopy,
  IconLink,
  IconLinkOff,
} from "@tabler/icons-react"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog"

import { createShareAction, revokeShareAction } from "@/app/studio/[projectId]/actions"
import { buildShareUrl } from "@/lib/studio/share-url"

export type ShareDialogProps = {
  projectId: string
  /** `null` when there's no persisted version to pin a share to (a fixture, or a project mid-generation) — Share is disabled in that case. */
  latestVersionId: string | null
  /** Fixture demo scenes aren't real projects (`StudioShell`'s `readOnly`) — there's nothing for `createShareAction` to own. */
  readOnly: boolean
}

type ShareUiState =
  | { kind: "private" }
  | { kind: "creating" }
  | { kind: "active"; token: string }
  | { kind: "revoking"; token: string }
  | { kind: "error"; message: string }

const COPY_FEEDBACK_MS = 2000

export function ShareDialog({ projectId, latestVersionId, readOnly }: ShareDialogProps) {
  const [state, setState] = useState<ShareUiState>({ kind: "private" })
  const [copied, setCopied] = useState(false)

  const disabled = readOnly || latestVersionId === null

  // Only reachable once `state.kind` is "active"/"revoking", which never
  // happens on the server-rendered first paint (state always starts
  // "private") — safe to read `window.location` here without an effect.
  const shareUrl =
    state.kind === "active" || state.kind === "revoking"
      ? buildShareUrl(window.location.origin, state.token)
      : null

  async function handleCreate() {
    if (!latestVersionId) return
    setState({ kind: "creating" })
    const result = await createShareAction(projectId, latestVersionId)
    if (!result.ok || !result.token) {
      setState({
        kind: "error",
        message: result.message ?? "공유 링크를 만들지 못했어요.",
      })
      return
    }
    setState({ kind: "active", token: result.token })
  }

  async function handleRevoke(token: string) {
    setState({ kind: "revoking", token })
    const result = await revokeShareAction(token, projectId)
    if (!result.ok) {
      setState({
        kind: "error",
        message: result.message ?? "링크를 비활성화하지 못했어요.",
      })
      return
    }
    setState({ kind: "private" })
  }

  async function handleCopy(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), COPY_FEEDBACK_MS)
    } catch {
      // Clipboard permission denied/unavailable — the link is still visible
      // and selectable as plain text in the dialog, so this fails soft.
    }
  }

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) setCopied(false)
      }}
    >
      <DialogTrigger
        render={
          <Button type="button" variant="secondary" size="sm" disabled={disabled} />
        }
      >
        <IconLink />
        링크 공유
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>읽기 전용 링크로 공유</DialogTitle>
          <DialogDescription>
            로그인 없이 재생만 가능한 unlisted 링크예요. 이 링크를 만들기 전까지
            프로젝트는 비공개예요.
          </DialogDescription>
        </DialogHeader>

        {state.kind === "private" && (
          <p className="text-sm text-muted-foreground">아직 공유 링크가 없어요.</p>
        )}

        {state.kind === "creating" && (
          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-2 text-sm text-muted-foreground"
          >
            <span
              className="size-2 animate-pulse rounded-full bg-current motion-reduce:animate-none"
              aria-hidden="true"
            />
            링크를 만들고 있어요…
          </div>
        )}

        {(state.kind === "active" || state.kind === "revoking") && shareUrl && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center gap-2 rounded-2xl bg-muted/60 p-2">
              <code className="flex-1 truncate text-xs" title={shareUrl}>
                {shareUrl}
              </code>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                onClick={() => handleCopy(shareUrl)}
                aria-label="링크 복사"
              >
                {copied ? <IconCheck /> : <IconCopy />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              방문자는 이 버전을 재생만 할 수 있어요. 편집 권한이나 다른 버전은
              공유되지 않아요.
            </p>
          </div>
        )}

        {state.kind === "error" && (
          <div className="flex items-start gap-2 rounded-2xl bg-destructive/10 p-3 text-destructive">
            <IconAlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span className="text-sm">{state.message}</span>
          </div>
        )}

        <DialogFooter>
          {(state.kind === "private" || state.kind === "error") && (
            <Button type="button" onClick={handleCreate} disabled={disabled}>
              <IconLink />
              공유 링크 만들기
            </Button>
          )}
          {state.kind === "creating" && (
            <Button type="button" disabled>
              링크를 만드는 중…
            </Button>
          )}
          {(state.kind === "active" || state.kind === "revoking") && (
            <Button
              type="button"
              variant="destructive"
              disabled={state.kind === "revoking"}
              onClick={() => handleRevoke(state.token)}
            >
              <IconLinkOff />
              {state.kind === "revoking" ? "비활성화하는 중…" : "링크 비활성화"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
