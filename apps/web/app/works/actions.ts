"use server"

import { revalidatePath } from "next/cache"
import { createProjectStoreFromEnv } from "@previz/storage"

import { requireSessionId } from "@/lib/session"

export type DeleteProjectState = { ok: boolean; message?: string }

/**
 * F-PS-010 delete-with-confirmation (US-PS-010 AC "삭제 전 확인하고 사용자의
 * 프로젝트만 접근한다"). The ownership check below is real: it reuses
 * `ProjectStore.getProject`, which already scopes strictly to the caller's
 * `ownerSessionId` (`packages/storage/src/project-store.ts`'s
 * `requireOwnedProject` — a project id that exists but belongs to a
 * different session comes back identical to a nonexistent one). So a
 * confirm click here can never touch another session's project.
 *
 * `ProjectStore.deleteProject` now exists (`packages/storage/src/types.ts`)
 * — this closes the seam a previous pass of this file flagged rather than
 * crossed (`docs/audit/00-summary.md` §G-4). Cascades to `scene_versions`/
 * `shares` at the DB level (`supabase/migrations/20260806095858_*.sql`), so
 * no separate cleanup is needed here.
 */
export async function deleteProjectAction(
  projectId: string
): Promise<DeleteProjectState> {
  const ownerSessionId = await requireSessionId()
  const store = createProjectStoreFromEnv()

  const owned = await store.getProject(projectId, ownerSessionId)
  if (!owned.ok || !owned.value) {
    return {
      ok: false,
      message: "이 프로젝트를 찾을 수 없거나 삭제할 권한이 없어요.",
    }
  }

  const result = await store.deleteProject(projectId, ownerSessionId)
  if (!result.ok) {
    return {
      ok: false,
      message: "삭제하지 못했어요. 잠시 후 다시 시도해 주세요.",
    }
  }

  revalidatePath("/works")
  return { ok: true }
}
