import { NextResponse } from "next/server"
import { start } from "workflow/api"
import { createProjectStoreFromEnv } from "@previz/storage"

import { requireSessionId } from "@/lib/session"
import { trackEvent } from "@/lib/analytics/track"
import { reviseSceneWorkflow } from "@/lib/studio/scene-workflow"
import type { StartedRunResponse } from "@/lib/studio/run-status"

type RouteParams = { params: Promise<{ projectId: string }> }

/**
 * Kicks off `revise_scene` (F-PS-005) against `projectId`'s latest stored
 * version. Same fire-and-forget shape as the generate route — see its
 * header.
 */
export async function POST(
  request: Request,
  { params }: RouteParams
): Promise<NextResponse<StartedRunResponse | { error: string }>> {
  const { projectId } = await params
  const ownerSessionId = await requireSessionId()

  const body = (await request.json().catch(() => ({}))) as { utterance?: unknown }
  const utterance = typeof body.utterance === "string" ? body.utterance.trim() : ""
  if (!utterance) {
    return NextResponse.json({ error: "empty_utterance" }, { status: 400 })
  }

  const store = createProjectStoreFromEnv()
  const project = await store.getProject(projectId, ownerSessionId)
  if (!project.ok || !project.value) {
    return NextResponse.json({ error: "project_not_found" }, { status: 404 })
  }

  const versions = await store.listVersions(projectId, ownerSessionId)
  if (!versions.ok || versions.value.length === 0) {
    return NextResponse.json({ error: "no_versions_yet" }, { status: 409 })
  }

  const latest = versions.value[versions.value.length - 1]!
  const createdAt = new Date().toISOString()

  // F-PS-011 `revision_requested` — fired here (at kickoff, once the
  // project/version lookups above have already confirmed there's
  // something to revise), not inside the workflow step: the reference
  // point every `revision_succeeded`/`revision_failed`'s `elapsed_ms`
  // measures from is "the user asked for this revision", which is exactly
  // this moment.
  await trackEvent({
    name: "revision_requested",
    ps_sid: ownerSessionId,
    project_id: projectId,
    properties: { request_length: utterance.length, prior_version_seq: latest.seq },
  }).catch(() => {})

  const run = await start(reviseSceneWorkflow, [
    {
      projectId,
      ownerSessionId,
      graph: latest.graph,
      utterance,
      versionId: crypto.randomUUID(),
      createdAt,
      priorVersionSeq: latest.seq,
    },
  ])

  return NextResponse.json({ runId: run.runId })
}
