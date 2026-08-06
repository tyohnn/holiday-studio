import { IconMovie } from "@tabler/icons-react"

type StudioPageProps = {
  params: Promise<{ projectId: string }>
}

// Studio preview (IA-PS-020, tabs 21~23: Preview Canvas / Agent Chat /
// Shot Timeline). Deliberately just a placeholder — the 3D preview, agent
// chat stream, and shot timeline are a separate task that connects to
// previz-runtime (F-PS-003~005). This page only proves the route resolves
// and carries the generated project id through.
export default async function StudioPage({ params }: StudioPageProps) {
  const { projectId } = await params

  return (
    <main className="flex flex-1 items-center justify-center px-4 py-16 sm:px-6">
      <div className="flex max-w-md flex-col items-center gap-3 text-center">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-muted">
          <IconMovie className="size-6 text-muted-foreground" aria-hidden="true" />
        </div>
        <h1 className="font-heading text-xl font-medium">
          Studio 프리뷰는 previz-runtime 연결 후 구현
        </h1>
        <p className="text-sm text-muted-foreground">
          Preview Canvas · Agent Chat · Shot Timeline은 이후 작업에서 붙습니다.
          지금은 프로젝트 라우팅만 확인하는 자리표시자예요.
        </p>
        <p className="mt-2 rounded-full bg-muted px-3 py-1 font-mono text-xs text-muted-foreground">
          project: {projectId}
        </p>
      </div>
    </main>
  )
}
