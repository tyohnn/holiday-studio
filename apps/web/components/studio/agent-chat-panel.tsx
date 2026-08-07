"use client"

/**
 * Agent Chat (PG-PS-002 tab 22 / F-PS-002 / F-PS-005 / F-PS-007).
 *
 * This panel does double duty as the version history: each stored
 * `Version` (F-PS-007) renders as one log entry — what produced it
 * (generate / revise / restore) and any `ClampReport[]` it carries, with a
 * restore-to-here control on every entry but the current one. There is no
 * separate "version history" pane in the IA (`docs/specs/ia-screens.md`'s
 * tabs 21~23 are Preview / Chat / Timeline only), and a version *is*
 * exactly the durable record of one chat turn, so folding the two here
 * avoids inventing a fourth screen area for the same data.
 *
 * `ClampReport[]` surfacing is load-bearing, not decorative: 04-agent.md
 * §4 — "P-09(배우 4명·30초)가 조용히 2명·15초가 되면 그 프롬프트는 게이트에서
 * FAIL이다" — a silent reduction is a release-gate failure, so every
 * report's `humanMessage` is rendered directly, never summarized away.
 */

import { useEffect, useRef, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import {
  IconAlertTriangle,
  IconArrowBackUp,
  IconMessageChatbot,
  IconScissors,
  IconSend2,
  IconSparkles,
} from "@tabler/icons-react"
import type { Version } from "@previz/scene-graph"
import { Button } from "@workspace/ui/components/button"
import { Textarea } from "@workspace/ui/components/textarea"
import { ScrollArea } from "@workspace/ui/components/scroll-area"

import { restoreVersionAction } from "@/app/studio/[projectId]/actions"
import { useRunStatus } from "@/components/studio/use-run-status"
import type { RunStatusResponse } from "@/lib/studio/run-status"

export type AgentChatPanelProps = {
  projectId: string
  /** Ascending by `seq` — `scene-source.ts`'s `loadSceneSource` already orders it this way. */
  versions: Version[]
  /** Fixture demo scenes (`/studio/alley-encounter` etc.) aren't backed by a real project row, so there's nothing to revise or restore. */
  readOnly: boolean
}

function originSummary(version: Version): string {
  switch (version.origin.kind) {
    case "generate":
      return `“${version.origin.prompt}”`
    case "revise":
      return `“${version.origin.prompt}” · ${version.origin.ops.length}군데 수정`
    case "restore":
      return "이전 버전으로 되돌렸어요"
  }
}

function originIcon(kind: Version["origin"]["kind"]) {
  if (kind === "restore") return <IconArrowBackUp className="size-4" aria-hidden="true" />
  return <IconSparkles className="size-4" aria-hidden="true" />
}

export function AgentChatPanel({ projectId, versions, readOnly }: AgentChatPanelProps) {
  const router = useRouter()
  const [draft, setDraft] = useState("")
  const [runId, setRunId] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState(false)
  const [restorePending, startRestoreTransition] = useTransition()
  const [restoringVersionId, setRestoringVersionId] = useState<string | null>(null)
  const helpTextId = "agent-chat-help"
  const listEndRef = useRef<HTMLDivElement>(null)

  const runStatus = useRunStatus(projectId, runId)
  const busy = submitting || runStatus?.status === "pending" || runStatus?.status === "running"

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ block: "end" })
  }, [versions.length, runStatus])

  useEffect(() => {
    if (runStatus?.status === "completed") {
      if (runStatus.result.ok) {
        router.refresh()
      }
      // On failure the run stays terminal in `runStatus`; the error bubble
      // below reads straight from it. `runId` is cleared on the next
      // submit, not here, so the failure message stays visible until then.
    }
  }, [runStatus, router])

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const utterance = draft.trim()
    if (!utterance || busy || readOnly) return

    setSubmitting(true)
    setSubmitError(false)
    setDraft("")
    try {
      const res = await fetch(`/api/studio/${projectId}/revise`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ utterance }),
      })
      if (!res.ok) throw new Error(`revise request failed: ${res.status}`)
      const data = (await res.json()) as { runId?: string }
      if (data.runId) setRunId(data.runId)
    } catch {
      // Network-level failure (never reached the workflow at all) — the
      // existing scene stays exactly as it was, per F-PS-005's data rule
      // ("validation 실패는 기존 버전 유지"), extended here to "never even
      // started" failures too. Kept as its own flag rather than a fake
      // `runId` so `useRunStatus` never polls a run that doesn't exist.
      setSubmitError(true)
    } finally {
      setSubmitting(false)
    }
  }

  function handleRestore(versionId: string) {
    setRestoringVersionId(versionId)
    startRestoreTransition(async () => {
      await restoreVersionAction(projectId, versionId)
      setRestoringVersionId(null)
    })
  }

  const latestVersionId = versions.at(-1)?.id
  const failureMessage = submitError
    ? "수정 요청을 보내지 못했어요. 네트워크를 확인하고 다시 시도해 주세요."
    : describeRunFailure(runStatus)

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-border px-4 py-3">
        <h2 className="font-heading text-sm font-medium">Agent Chat</h2>
        <p className="text-xs text-muted-foreground">
          {readOnly ? "데모 씬은 대화·수정을 지원하지 않아요." : "생성·수정 대화가 여기 쌓여요."}
        </p>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-3 p-4">
          {versions.length === 0 && (
            <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
              <div className="flex size-10 items-center justify-center rounded-2xl bg-muted">
                <IconMessageChatbot className="size-5 text-muted-foreground" aria-hidden="true" />
              </div>
              <p className="text-sm font-medium">아직 대화가 없어요</p>
            </div>
          )}

          {versions.map((version) => (
            <article
              key={version.id}
              className="flex flex-col gap-2 rounded-2xl bg-muted/60 p-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <span className="mt-0.5 text-muted-foreground">
                    {originIcon(version.origin.kind)}
                  </span>
                  <div className="flex flex-col gap-0.5">
                    <p className="text-sm">{originSummary(version)}</p>
                    <p className="text-[11px] text-muted-foreground">v{version.seq}</p>
                  </div>
                </div>
                {!readOnly && version.id !== latestVersionId && (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={restorePending && restoringVersionId === version.id}
                    onClick={() => handleRestore(version.id)}
                    className="shrink-0"
                  >
                    <IconArrowBackUp />
                    {restorePending && restoringVersionId === version.id ? "복원 중…" : "이 버전으로"}
                  </Button>
                )}
              </div>

              {version.clampReports.length > 0 && (
                <div className="flex flex-col gap-1 rounded-xl bg-amber-500/10 p-2 text-amber-700 dark:text-amber-400">
                  {version.clampReports.map((report, index) => (
                    <p key={index} className="flex items-start gap-1.5 text-xs">
                      <IconScissors className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                      <span>{report.humanMessage}</span>
                    </p>
                  ))}
                </div>
              )}
            </article>
          ))}

          {busy && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-center gap-2 rounded-2xl bg-muted/40 p-3 text-xs text-muted-foreground"
            >
              <span
                className="size-2 animate-pulse rounded-full bg-current motion-reduce:animate-none"
                aria-hidden="true"
              />
              장면을 수정하고 있어요…
            </div>
          )}

          {failureMessage && (
            <div className="flex items-start gap-2 rounded-2xl bg-destructive/10 p-3 text-xs text-destructive">
              <IconAlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>{failureMessage}</span>
            </div>
          )}

          <div ref={listEndRef} />
        </div>
      </ScrollArea>

      <form onSubmit={handleSubmit} className="flex flex-col gap-2 border-t border-border p-3">
        <Textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
              event.currentTarget.form?.requestSubmit()
            }
          }}
          placeholder="예: 카메라를 조금 더 가까이 옮겨줘"
          aria-label="에이전트에게 수정 요청하기"
          aria-describedby={helpTextId}
          disabled={readOnly}
          className="min-h-16 resize-none rounded-2xl text-sm"
        />
        <div className="flex items-center justify-between gap-2">
          <p id={helpTextId} className="text-xs text-muted-foreground">
            {readOnly ? "데모 씬은 수정할 수 없어요." : "⌘/Ctrl + Enter로 바로 보내기"}
          </p>
          <Button type="submit" size="sm" disabled={readOnly || busy || !draft.trim()}>
            <IconSend2 />
            보내기
          </Button>
        </div>
      </form>
    </div>
  )
}

function describeRunFailure(status: RunStatusResponse | null): string | null {
  if (!status) return null
  if (status.status === "completed" && !status.result.ok) return status.result.userMessage
  if (status.status === "failed" || status.status === "cancelled") {
    return "수정을 처리하지 못했어요. 다시 시도해 주세요."
  }
  return null
}
