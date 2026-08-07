"use server"

import { revalidatePath } from "next/cache"
import { createProjectStoreFromEnv } from "@previz/storage"

import { requireSessionId } from "@/lib/session"
import { trackEvent } from "@/lib/analytics/track"
import { sha256Hex } from "@/lib/analytics/hash"
import { findVersionSeq } from "@/lib/studio/version-lookup"

export type RestoreVersionState = { ok: boolean; message?: string }

/**
 * F-PS-007 / US-PS-007 restore-to-previous. `restoreVersion`
 * (`@previz/storage`) clones the target version's graph into a brand-new
 * *latest* version via `@previz/scene-graph`'s `restoreForward` — existing
 * history rows are never touched (the acceptance criterion "복원이 기존
 * 이력을 삭제하지 않는다"). No agent/LLM call involved, so this is a plain
 * Server Action rather than a durable workflow — `restoreForward` is a
 * pure, synchronous function (`packages/scene-graph/src/version.ts`).
 */
export async function restoreVersionAction(
  projectId: string,
  versionId: string
): Promise<RestoreVersionState> {
  const ownerSessionId = await requireSessionId()
  const store = createProjectStoreFromEnv()

  // F-PS-011 `version_restored.properties.restored_from_version_seq` needs
  // the *source* version's seq — `restoreVersion` below only returns the
  // brand-new version it creates, so this is looked up up-front (best
  // effort: `null` just means the analytics event below is skipped, it
  // never blocks the restore itself).
  const restoredFromVersionSeq = await findVersionSeq(
    store,
    projectId,
    ownerSessionId,
    versionId
  )

  const result = await store.restoreVersion({
    projectId,
    ownerSessionId,
    versionId,
    newVersionId: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  })

  if (!result.ok) {
    return {
      ok: false,
      message: "이전 버전으로 되돌리는 데 실패했어요. 잠시 후 다시 시도해 주세요.",
    }
  }

  if (restoredFromVersionSeq !== null) {
    await trackEvent({
      name: "version_restored",
      ps_sid: ownerSessionId,
      project_id: projectId,
      properties: {
        restored_from_version_seq: restoredFromVersionSeq,
        new_version_seq: result.value.seq,
      },
    }).catch(() => {})
  }

  revalidatePath(`/studio/${projectId}`)
  return { ok: true }
}

/**
 * F-PS-009 / US-PS-009 explicit share creation (D-01: sharing is never
 * implicit — a project is private until the owner takes this action). The
 * client never talks to `@previz/storage` directly (D-06's "Supabase
 * 클라이언트를 라우트·컴포넌트에 흩뿌리지 않는다"), and this action returns
 * only the bare `token` the visitor-facing `/s/[token]` route needs — never
 * `ownerSessionId`, and never a raw `StorageError.kind`/`message` (F-PS-009
 * 데이터 규칙: "원본 private metadata와 편집 API 미노출" — an operator-side
 * reason code is exactly the kind of internal detail that rule is about).
 */
export type CreateShareState = { ok: boolean; token?: string; message?: string }

export async function createShareAction(
  projectId: string,
  versionId: string
): Promise<CreateShareState> {
  const ownerSessionId = await requireSessionId()
  const store = createProjectStoreFromEnv()

  const result = await store.createShare(projectId, ownerSessionId, versionId)
  if (!result.ok) {
    return {
      ok: false,
      message: "공유 링크를 만들지 못했어요. 잠시 후 다시 시도해 주세요.",
    }
  }

  // F-PS-011 `share_created.properties.version_seq` — `createShare` only
  // returns the `ShareToken` (token/projectId/versionId/timestamps, no
  // `seq`), so this is a best-effort lookup after the fact; a lookup
  // failure only skips the analytics event, never the share itself (the
  // share was already created above).
  const versionSeq = await findVersionSeq(store, projectId, ownerSessionId, versionId)
  if (versionSeq !== null) {
    await trackEvent({
      name: "share_created",
      ps_sid: ownerSessionId,
      project_id: projectId,
      properties: { version_seq: versionSeq },
    }).catch(() => {})
  }

  return { ok: true, token: result.value.token }
}

/**
 * F-PS-009 explicit revoke ("제작자는 링크를 비활성화할 수 있다"). Idempotent
 * at the storage layer already (`revokeShare`'s doc comment) — revoking an
 * already-revoked token is a success, not an error, so the UI never needs
 * to special-case a double-click.
 */
export type RevokeShareState = { ok: boolean; message?: string }

/**
 * `projectId` is not needed by `revokeShare` itself (a token is
 * self-scoping — see `ProjectStore.revokeShare`'s doc comment), but
 * `revokeShare` returns only `void` on success, and `share_revoked`
 * (F-PS-011) still needs a `project_id` for its envelope. `ShareDialog`
 * already has its own `projectId` prop, so this is threaded through from
 * there rather than re-resolving it server-side via a
 * `resolveShare(token)` call that would only work *before* revocation
 * (after, the token no longer resolves — F-PS-009's "revoked ⇒ 404" rule).
 */
export async function revokeShareAction(
  token: string,
  projectId: string
): Promise<RevokeShareState> {
  const ownerSessionId = await requireSessionId()
  const store = createProjectStoreFromEnv()

  const result = await store.revokeShare(token, ownerSessionId)
  if (!result.ok) {
    return {
      ok: false,
      message: "링크를 비활성화하지 못했어요. 잠시 후 다시 시도해 주세요.",
    }
  }

  const shareIdHash = await sha256Hex(token)
  await trackEvent({
    name: "share_revoked",
    ps_sid: ownerSessionId,
    project_id: projectId,
    properties: { share_id_hash: shareIdHash },
  }).catch(() => {})

  return { ok: true }
}
