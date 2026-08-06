import Link from "next/link"
import { IconFolderOpen, IconPlus } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"

// My Works (IA-PS-030 / PG-PS-003) — route with the empty state only for
// now. There is no storage driver wired up yet (D-06), so every visit is
// necessarily the empty state; the project-card grid and loading skeleton
// land once a data layer exists.
export default function WorksPage() {
  return (
    <main className="flex min-h-svh flex-col">
      <header className="flex items-center justify-between border-b border-border px-4 py-3 sm:px-6">
        <h1 className="text-sm font-medium">My Works</h1>
        <Button size="sm" nativeButton={false} render={<Link href="/" />}>
          <IconPlus />새 장면
        </Button>
      </header>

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
          <Button
            className="mt-2"
            nativeButton={false}
            render={<Link href="/" />}
          >
            <IconPlus />
            첫 장면 만들기
          </Button>
        </div>
      </div>
    </main>
  )
}
