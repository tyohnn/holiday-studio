"use client"

/**
 * Polls `GET /api/studio/[projectId]/runs/[runId]` (`lib/studio/run-status.ts`)
 * until the run reaches a terminal status, for both the first-generation
 * "pending" screen (`generating-screen.tsx`) and revision requests from
 * the Agent Chat panel.
 *
 * Why polling and not a live stream: `docs/architecture/04-agent.md` §5
 * describes wiring the Studio chat to `getWritable()` + `WorkflowChatTransport`
 * for live, resumable token streaming. `WorkflowChatTransport` lives in
 * `@workflow/ai`, which is not installed in this workspace (checked:
 * `pnpm-lock.yaml`/`node_modules` have no `@workflow/ai` at any version),
 * and isn't in the task's list of what's available
 * ("`ai`, `@ai-sdk/react`, `@ai-sdk/workflow` via the agent package,
 * `workflow`"). This hook is the fallback that's actually buildable from
 * what's installed: `scene-workflow.ts` still calls `getWritable()` and
 * forwards it into `planScene`/`reviseScene` (so the wiring the doc
 * describes is real and load-bearing for a future streaming UI), but nothing
 * client-side reads `run.readable` yet — this hook polls `run.status` /
 * `run.returnValue` instead. Flagged in the implementation report as an
 * `@previz/agent`/Workflow SDK API-availability gap, not a shortcut taken
 * lightly.
 */

import { useEffect, useState } from "react"
import type { RunStatusResponse } from "@/lib/studio/run-status"

const POLL_INTERVAL_MS = 1200
const POLL_RETRY_AFTER_ERROR_MS = 2500

type ResponseForRun = { runId: string; response: RunStatusResponse }

export function useRunStatus(
  projectId: string,
  runId: string | null
): RunStatusResponse | null {
  // Keyed by the `runId` it belongs to, so a stale response for a
  // just-abandoned run can never be mistaken for the current one. The
  // "pending" state while waiting on the first response is *derived*
  // below (not set synchronously in the effect) precisely to sidestep the
  // usual setState-in-effect footgun this hook would otherwise have.
  const [latest, setLatest] = useState<ResponseForRun | null>(null)

  useEffect(() => {
    if (!runId) return
    const activeRunId = runId

    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined

    async function poll() {
      try {
        const res = await fetch(`/api/studio/${projectId}/runs/${activeRunId}`, {
          cache: "no-store",
        })
        if (!res.ok) throw new Error(`run-status request failed: ${res.status}`)
        const data = (await res.json()) as RunStatusResponse
        if (cancelled) return
        setLatest({ runId: activeRunId, response: data })
        if (data.status === "pending" || data.status === "running") {
          timer = setTimeout(poll, POLL_INTERVAL_MS)
        }
      } catch {
        if (cancelled) return
        timer = setTimeout(poll, POLL_RETRY_AFTER_ERROR_MS)
      }
    }

    poll()

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [projectId, runId])

  if (!runId) return null
  if (latest && latest.runId === runId) return latest.response
  return { status: "pending" }
}
