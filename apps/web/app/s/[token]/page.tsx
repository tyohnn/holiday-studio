import Link from "next/link"
import { IconLinkOff } from "@tabler/icons-react"
import { createProjectStoreFromEnv } from "@previz/storage"

import { SharePlayer } from "@/components/share/share-player"
import { trackEvent } from "@/lib/analytics/track"
import { sha256Hex } from "@/lib/analytics/hash"
import { readSessionId } from "@/lib/session"
import { resolveShareViewState } from "@/lib/share/token-state"

type ShareViewerPageProps = {
  params: Promise<{ token: string }>
}

// Share Viewer (IA-PS-040 / PG-PS-004 / F-PS-009). Resolves the token via
// `@previz/storage`'s `resolveShare` — a live token renders a read-only
// player of the pinned version (`SharePlayer`); a missing, revoked, or
// otherwise unresolvable token renders the same safe "invalid link" state
// as before (`resolveShareViewState` collapses all of those into one
// `"invalid"` branch on purpose — see that module's header). Private by
// default (D-01): nothing here is reachable without the exact token, and
// `resolveShare` never returns an owner session id or edit path.
export default async function ShareViewerPage({
  params,
}: ShareViewerPageProps) {
  const { token } = await params

  const store = createProjectStoreFromEnv()
  const result = await store.resolveShare(token)
  const state = resolveShareViewState(result)

  if (state.kind === "invalid") {
    return <InvalidShareLink />
  }

  const { project, version } = state.share

  // F-PS-011 `share_viewed` — the visitor's own `ps_sid` (never the
  // project owner's, and never the raw token — `share_id_hash` is a
  // sha256 digest, see `@/lib/analytics/hash`). Best-effort: skipped
  // outright if this is the very first request before proxy's Set-Cookie
  // has round-tripped (`readSessionId` returns `null` then) rather than
  // emitting an event with an empty `ps_sid`, which `AnalyticsEventSchema`
  // would reject anyway.
  const viewerSessionId = await readSessionId()
  if (viewerSessionId) {
    const shareIdHash = await sha256Hex(token)
    await trackEvent({
      name: "share_viewed",
      ps_sid: viewerSessionId,
      project_id: project.id,
      properties: { share_id_hash: shareIdHash },
    }).catch(() => {})
  }

  return (
    <main className="flex min-h-svh flex-col items-center bg-black">
      <SharePlayer title={project.title} graph={version.graph} />
    </main>
  )
}

function InvalidShareLink() {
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
