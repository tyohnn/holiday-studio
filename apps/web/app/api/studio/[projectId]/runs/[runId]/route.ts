import { NextResponse } from "next/server"
import { getRun } from "workflow/api"

import { requireSessionId } from "@/lib/session"
import type { SceneWorkflowResult } from "@/lib/studio/scene-workflow"
import type { RunStatusResponse } from "@/lib/studio/run-status"

type RouteParams = { params: Promise<{ projectId: string; runId: string }> }

/**
 * Polling endpoint the Agent Chat panel uses while `parsing`/`repairing`
 * (US-PS-002) — shared by both the generate and revise kickoff routes,
 * since a `Run`'s shape doesn't depend on which workflow started it.
 *
 * `requireSessionId()` guards this behind *some* valid `ps_sid` cookie,
 * but does not check that this particular session started `runId` —
 * `runId`s are opaque, per-run ids the client only ever learns from a
 * kickoff response it made itself, so this is in line with the same
 * "possession of an unguessable token is the credential" posture
 * `@previz/storage`'s share tokens use (`resolveShare`'s doc comment),
 * scoped down for a closed alpha rather than a public share surface.
 */
export async function GET(
  _request: Request,
  { params }: RouteParams
): Promise<NextResponse<RunStatusResponse>> {
  await requireSessionId()
  const { runId } = await params

  try {
    const run = getRun<SceneWorkflowResult>(runId)
    const status = await run.status

    if (status === "completed") {
      const result = await run.returnValue
      return NextResponse.json({ status, result })
    }
    if (status === "pending" || status === "running") {
      return NextResponse.json({ status })
    }
    if (status === "cancelled") {
      return NextResponse.json({ status })
    }
    return NextResponse.json({ status: "failed" })
  } catch {
    // Unknown/expired/malformed runId (`getRun` throws
    // `WorkflowRunNotFoundError` rather than returning null) — reported to
    // the client the same as a workflow-level failure so the Agent Chat
    // panel's polling loop always terminates instead of retrying forever.
    return NextResponse.json({ status: "failed" })
  }
}
