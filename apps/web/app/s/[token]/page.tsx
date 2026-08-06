import Link from "next/link"
import { IconLinkOff } from "@tabler/icons-react"

type ShareViewerPageProps = {
  params: Promise<{ token: string }>
}

// Share Viewer (IA-PS-040 / PG-PS-004) — route with the invalid/revoked
// token error state only. There is no share resolver wired up yet
// (F-PS-009 / D-06's `resolveShare`), so every token currently resolves to
// this state; the read-only player lands once shares can be created.
export default async function ShareViewerPage({
  params,
}: ShareViewerPageProps) {
  // Awaited (not rendered) to keep the route dynamic on the token segment
  // once resolveShare(token) exists — no lookup happens yet.
  await params

  return (
    <main className="flex min-h-svh items-center justify-center px-4 py-16 sm:px-6">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-muted">
          <IconLinkOff
            className="size-6 text-muted-foreground"
            aria-hidden="true"
          />
        </div>
        <h1 className="font-heading text-xl font-medium">
          이 링크는 더 이상 유효하지 않아요
        </h1>
        <p className="text-sm text-muted-foreground">
          링크가 잘못됐거나, 만료됐거나, 제작자가 공유를 중단했을 수 있어요.
          링크를 보낸 사람에게 새 링크를 요청해 보세요.
        </p>
        <Link
          href="/"
          className="mt-2 text-sm font-medium text-primary underline underline-offset-4 hover:no-underline"
        >
          Previz Studio 둘러보기
        </Link>
      </div>
    </main>
  )
}
