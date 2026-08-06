import Link from "next/link"
import {
  IconAlertTriangle,
  IconFolderOpen,
  IconPlus,
} from "@tabler/icons-react"
import type { SceneGraph } from "@previz/scene-graph"
import { createProjectStoreFromEnv, type Project } from "@previz/storage"
import { Button } from "@workspace/ui/components/button"

import { ProjectCard } from "@/components/works/project-card"
import { readSessionId } from "@/lib/session"
import { resolveWorksViewState } from "@/lib/works/works-state"

// My Works (IA-PS-030 / PG-PS-003 / F-PS-010) — lists this session's
// projects (`listProjects`, scoped to the `ps_sid` cookie, D-01), most
// recently updated first. "로딩" is `app/works/loading.tsx`'s Suspense
// boundary; this component only ever renders the settled ready/empty/error
// state (`resolveWorksViewState`).
export default async function WorksPage() {
  const ownerSessionId = await readSessionId()

  // No `ps_sid` cookie yet at all (the very first request, before proxy's
  // Set-Cookie has round-tripped) can only mean "this session owns nothing
  // yet" — same treatment `loadSceneSource` gives a missing session
  // (`lib/studio/scene-source.ts`), not an error state.
  const state = ownerSessionId
    ? resolveWorksViewState(
        await createProjectStoreFromEnv().listProjects(ownerSessionId)
      )
    : ({ kind: "empty" as const })

  return (
    <main className="flex min-h-svh flex-col">
      <header className="flex items-center justify-between border-b border-border px-4 py-3 sm:px-6">
        <h1 className="text-sm font-medium">My Works</h1>
        <Button size="sm" nativeButton={false} render={<Link href="/" />}>
          <IconPlus />새 장면
        </Button>
      </header>

      {state.kind === "ready" && ownerSessionId && (
        <ProjectGrid projects={state.projects} ownerSessionId={ownerSessionId} />
      )}
      {state.kind === "empty" && <EmptyState />}
      {state.kind === "error" && <ErrorState />}
    </main>
  )
}

type ProjectGridProps = {
  projects: Project[]
  ownerSessionId: string
}

// F-PS-010 "썸네일" (D-06): each card needs its latest version's graph to
// render a `t = 0` thumbnail (`@/lib/works/thumbnail`) — there is no
// bulk/batched read on `ProjectStore` for this, so these run as one
// `listVersions` per project, in parallel. Deliberately not fetched inside
// `ProjectCard` itself, which would force each card to be its own
// server-async component and lose the simple list shape; `Promise.all`
// here keeps `ProjectStore` calls in one place at the top of the tree, same
// as every other route in this app (D-06's repository-layer discipline).
async function ProjectGrid({ projects, ownerSessionId }: ProjectGridProps) {
  const store = createProjectStoreFromEnv()

  const graphs: (SceneGraph | null)[] = await Promise.all(
    projects.map(async (project) => {
      const versions = await store.listVersions(project.id, ownerSessionId)
      if (!versions.ok || versions.value.length === 0) return null
      // listVersions orders by seq ascending (project-store.ts) — last is latest.
      return versions.value[versions.value.length - 1]!.graph
    })
  )

  return (
    <ul className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-3 sm:p-6 lg:grid-cols-4">
      {projects.map((project, index) => (
        <ProjectCard key={project.id} project={project} graph={graphs[index] ?? null} />
      ))}
    </ul>
  )
}

function EmptyState() {
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-16 sm:px-6">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-muted">
          <IconFolderOpen
            className="size-6 text-muted-foreground"
            aria-hidden="true"
          />
        </div>
        <h2 className="font-heading text-lg font-medium">
          아직 작품이 없어요
        </h2>
        <p className="text-sm text-muted-foreground">
          장면을 한 문단으로 설명하면 첫 previz가 여기 목록에 쌓이기
          시작해요.
        </p>
        <Button className="mt-2" nativeButton={false} render={<Link href="/" />}>
          <IconPlus />
          첫 장면 만들기
        </Button>
      </div>
    </div>
  )
}

function ErrorState() {
  return (
    <div className="flex flex-1 items-center justify-center px-4 py-16 sm:px-6">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
          <IconAlertTriangle className="size-6" aria-hidden="true" />
        </div>
        <h2 className="font-heading text-lg font-medium">
          목록을 불러오지 못했어요
        </h2>
        <p className="text-sm text-muted-foreground">
          네트워크 상태를 확인하고 다시 시도해 주세요. 프로젝트 데이터는
          안전해요.
        </p>
        <Link
          href="/works"
          className="mt-2 text-sm font-medium text-primary underline underline-offset-4 hover:no-underline"
        >
          다시 시도
        </Link>
      </div>
    </div>
  )
}
