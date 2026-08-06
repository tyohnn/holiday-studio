"use client"

/**
 * Full-screen "generating" state for a project that has no version yet
 * (US-PS-002 / UX principle 3: "에이전트 작업 중에도 진행 상태를 보여 도파민을
 * 끊지 않는다" — never a dead screen while the first `plan_scene` run is
 * in flight).
 *
 * The rotating labels below are client-side UI pacing, not literal
 * `parsing`/`validating`/`repairing` telemetry from the backend —
 * `@previz/agent`'s `planScene()` is a single atomic async call with no
 * progress callback, so this app has no real mid-flight substep signal to
 * render (see `use-run-status.ts`'s header for the related streaming
 * gap). What *is* real: the terminal outcome (ready vs. failed, and
 * whether a repair pass fired) comes straight from `SceneWorkflowResult`
 * once the poll resolves — nothing about the actual result is invented.
 */

import { useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { IconAlertTriangle, IconSparkles } from "@tabler/icons-react"
import { Button } from "@workspace/ui/components/button"

import { useRunStatus } from "@/components/studio/use-run-status"

const PACING_LABELS = [
  "장면을 구상하고 있어요…",
  "배우와 소품을 배치하고 있어요…",
  "카메라와 타이밍을 계산하고 있어요…",
  "규칙을 검증하고 있어요…",
]

const PACING_INTERVAL_MS = 2600

export type GeneratingScreenProps = {
  projectId: string
  /** From Compose's redirect query param, or `null` if this screen was reached without one (e.g. a stale reload). */
  initialRunId: string | null
}

export function GeneratingScreen({ projectId, initialRunId }: GeneratingScreenProps) {
  const router = useRouter()
  const [runId, setRunId] = useState<string | null>(initialRunId)
  const [labelIndex, setLabelIndex] = useState(0)
  const status = useRunStatus(projectId, runId)
  // Guards against double-firing the kickoff fetch (e.g. under Strict
  // Mode's double-effect in dev) — a ref rather than state since nothing
  // needs to render off it.
  const startedRef = useRef(false)

  // No runId to attach to (e.g. this project's generation was kicked off
  // in a session/tab this screen doesn't know about, or a previous attempt
  // failed before ever producing a version) — start one ourselves rather
  // than showing a dead screen.
  useEffect(() => {
    if (runId || startedRef.current) return
    startedRef.current = true
    fetch(`/api/studio/${projectId}/generate`, { method: "POST" })
      .then((res) => res.json())
      .then((data: { runId?: string }) => {
        if (data.runId) setRunId(data.runId)
      })
      .catch(() => {
        startedRef.current = false
      })
  }, [projectId, runId])

  useEffect(() => {
    if (status?.status !== "pending" && status?.status !== "running") return
    const timer = setInterval(
      () => setLabelIndex((i) => (i + 1) % PACING_LABELS.length),
      PACING_INTERVAL_MS
    )
    return () => clearInterval(timer)
  }, [status?.status])

  useEffect(() => {
    if (status?.status === "completed" && status.result.ok) {
      router.refresh()
    }
  }, [status, router])

  function retry() {
    startedRef.current = false
    setRunId(null)
  }

  const failed =
    status?.status === "failed" ||
    status?.status === "cancelled" ||
    (status?.status === "completed" && !status.result.ok)

  const failureMessage =
    status?.status === "completed" && !status.result.ok
      ? status.result.userMessage
      : "장면을 만드는 데 실패했어요. 다시 시도해 주세요."

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      {failed ? (
        <>
          <div className="flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
            <IconAlertTriangle className="size-6" aria-hidden="true" />
          </div>
          <div className="flex flex-col gap-1">
            <p className="text-sm font-medium">{failureMessage}</p>
          </div>
          <Button type="button" onClick={retry}>
            <IconSparkles />
            다시 시도
          </Button>
        </>
      ) : (
        <>
          <div className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <span
              className="size-3 animate-pulse rounded-full bg-current motion-reduce:animate-none"
              aria-hidden="true"
            />
          </div>
          <p role="status" aria-live="polite" className="text-sm font-medium">
            {PACING_LABELS[labelIndex]}
          </p>
          <p className="max-w-xs text-xs text-muted-foreground">
            보통 1분 안에 첫 previz가 준비돼요.
          </p>
        </>
      )}
    </div>
  )
}
