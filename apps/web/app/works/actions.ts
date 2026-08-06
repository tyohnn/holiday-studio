"use server"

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
 * SEAM — reported per this task's instructions rather than crossed:
 * `ProjectStore` has no `deleteProject` method. Its full interface is
 * `createProject` / `getProject` / `listProjects` / `appendVersion` /
 * `listVersions` / `restoreVersion` / `createShare` / `revokeShare` /
 * `resolveShare` (`packages/storage/src/types.ts`) — nothing that deletes a
 * project row. The database side is already prepared for it:
 * `supabase/migrations/20260806095858_fix_service_role_grants_token_default_and_cascade.sql`
 * explicitly grants `delete` on `public.projects` and cascades
 * `scene_versions`/`shares`, with a comment noting "F-PS-010 puts project
 * deletion in scope". Adding the repository method itself means editing
 * `packages/storage/**`, which is outside this task's allowed scope (see
 * the hard constraints — three other agents own `packages/**` and
 * `apps/web/lib/studio/**` in this same pass). Rather than fabricate a
 * `deleteProject` call that doesn't exist (breaking the build) or silently
 * report success without deleting anything (lying to the user), this action
 * does the real ownership check and then reports the gap plainly. The
 * confirmation dialog (`@/components/works/delete-project-dialog`) is fully
 * wired and ready the moment `ProjectStore.deleteProject(projectId,
 * ownerSessionId)` exists — only this function's body needs to change.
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

  return {
    ok: false,
    message:
      "삭제 기능은 아직 준비 중이에요. 저장소 계층에 삭제 API가 추가되는 대로 열릴 예정이에요.",
  }
}
