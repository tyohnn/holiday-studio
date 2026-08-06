import { StudioShell } from "@/components/studio/studio-shell"
import { getSceneGraphForProject } from "@/lib/studio/scene-source"

type StudioPageProps = {
  params: Promise<{ projectId: string }>
}

// Studio (IA-PS-020, tabs 21~23: Preview Canvas / Agent Chat / Shot
// Timeline). This milestone is fixture-backed — see
// `@/lib/studio/scene-source`'s `TODO(F-PS-002/F-PS-007)` for the seam that
// swaps in the Scene Planning Agent + storage-backed version once those
// land. Everything below (`StudioShell` and its children) only depends on
// getting a valid `SceneGraph`, not on where it came from.
export default async function StudioPage({ params }: StudioPageProps) {
  const { projectId } = await params
  const graph = getSceneGraphForProject(projectId)

  return <StudioShell graph={graph} />
}
