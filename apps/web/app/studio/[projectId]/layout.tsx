import Link from "next/link"
import { IconArrowLeft } from "@tabler/icons-react"

// Studio (IA-PS-020 / PG-PS-002) — route + layout skeleton only for now.
// Preview Canvas / Agent Chat / Shot Timeline land in a later task; this
// layout just gives the route a stable chrome to build those tabs into.
export default function StudioLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="flex min-h-svh flex-col">
      <header className="flex items-center gap-3 border-b border-border px-4 py-3 sm:px-6">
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
      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  )
}
