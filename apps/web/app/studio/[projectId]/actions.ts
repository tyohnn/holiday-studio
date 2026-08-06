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
