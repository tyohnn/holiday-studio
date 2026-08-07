import { StudioShell } from "@/components/studio/studio-shell"
import { readSessionId } from "@/lib/session"
import { loadSceneSource } from "@/lib/studio/scene-source"

type StudioPageProps = {
  params: Promise<{ projectId: string }>
  /** `runId` is set by `app/actions.ts`'s Compose submit action when it kicks off the first generation (see that file). */
  searchParams: Promise<{ runId?: string }>
}

// Studio (IA-PS-020, tabs 21~23: Preview Canvas / Agent Chat / Shot
// Timeline). Loads the project's latest stored version via
// `loadSceneSource` (F-PS-002/F-PS-007's storage-backed seam); the three
// fixture demo slugs still resolve without touching storage at all.
export default async function StudioPage({ params, searchParams }: StudioPageProps) {
  const { projectId } = await params
  const { runId } = await searchParams
  const ownerSessionId = await readSessionId()

  const source = await loadSceneSource(projectId, ownerSessionId)

  return <StudioShell projectId={projectId} source={source} initialRunId={runId} />
}
