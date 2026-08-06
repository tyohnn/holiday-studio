import Link from "next/link"
import { IconArrowLeft } from "@tabler/icons-react"

// Studio (IA-PS-020 / PG-PS-002) — chrome shared by the Preview Canvas /
// Agent Chat / Shot Timeline screen built in app/studio/[projectId]/page.tsx.
//
// The header is a fixed `h-14` (rather than letting `py-3` size it from
// content) and the root uses `h-svh` (not `min-h-svh`) so that the content
// slot below it gets a *definite* height via flexbox — StudioShell's 3-pane
// desktop grid needs that to size the Preview Canvas pane, since
// `PrevizCanvas` sizes itself off `height: 100%` of its container (see
// `packages/previz-runtime/src/react/PrevizCanvas.tsx`), which is 0 against
// an auto-height ancestor.
export default function StudioLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="flex h-svh flex-col overflow-hidden">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-4 sm:px-6">
        <Link
          href="/"
          className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <IconArrowLeft className="size-4" aria-hidden="true" />
          Compose로 돌아가기
        </Link>
        <span aria-hidden="true" className="text-border">
          /
        </span>
        <span className="text-sm font-medium">Studio</span>
      </header>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  )
}
