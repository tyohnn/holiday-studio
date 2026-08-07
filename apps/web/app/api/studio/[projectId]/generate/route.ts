import { NextResponse } from "next/server"
import { start } from "workflow/api"
import { createProjectStoreFromEnv } from "@previz/storage"

import { requireSessionId } from "@/lib/session"
import { generateSceneWorkflow } from "@/lib/studio/scene-workflow"
import type { StartedRunResponse } from "@/lib/studio/run-status"

type RouteParams = { params: Promise<{ projectId: string }> }

/**
 * Kicks off `plan_scene` for `projectId` (04-agent.md §5's "'use workflow'
 * 라우트"). Fire-and-forget: `start()` enqueues the durable workflow run
 * and returns immediately with a `runId` the client polls via
 * `GET /api/studio/[projectId]/runs/[runId]` (`run-status.ts`).
 *
 * Called from two places: `app/actions.ts`'s Compose submit action (the
 * very first generation for a brand-new project — see that file for why
 * it calls `start()` directly instead of hitting this route over HTTP),
 * and the Agent Chat panel, for a "재시도" (retry) after a failure.
 */
export async function POST(
  request: Request,
  { params }: RouteParams
): Promise<NextResponse<StartedRunResponse | { error: string }>> {
  const { projectId } = await params
  const ownerSessionId = await requireSessionId()

  const store = createProjectStoreFromEnv()
  const project = await store.getProject(projectId, ownerSessionId)
  if (!project.ok || !project.value) {
    return NextResponse.json({ error: "project_not_found" }, { status: 404 })
  }

  const body = (await request.json().catch(() => ({}))) as { prompt?: unknown }
  const prompt =
    typeof body.prompt === "string" && body.prompt.trim().length > 0
      ? body.prompt.trim()
      : project.value.sourcePrompt

  const run = await start(generateSceneWorkflow, [
    {
      projectId,
      ownerSessionId,
      prompt,
      graphId: crypto.randomUUID(),
      versionId: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    },
  ])

  return NextResponse.json({ runId: run.runId })
}
