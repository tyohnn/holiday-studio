"use server"

import { revalidatePath } from "next/cache"
import { createProjectStoreFromEnv } from "@previz/storage"

import { requireSessionId } from "@/lib/session"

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

  return { ok: true, token: result.value.token }
}

/**
 * F-PS-009 explicit revoke ("제작자는 링크를 비활성화할 수 있다"). Idempotent
 * at the storage layer already (`revokeShare`'s doc comment) — revoking an
 * already-revoked token is a success, not an error, so the UI never needs
 * to special-case a double-click.
 */
export type RevokeShareState = { ok: boolean; message?: string }

export async function revokeShareAction(token: string): Promise<RevokeShareState> {
  const ownerSessionId = await requireSessionId()
  const store = createProjectStoreFromEnv()

  const result = await store.revokeShare(token, ownerSessionId)
  if (!result.ok) {
    return {
      ok: false,
      message: "링크를 비활성화하지 못했어요. 잠시 후 다시 시도해 주세요.",
    }
  }

  return { ok: true }
}
