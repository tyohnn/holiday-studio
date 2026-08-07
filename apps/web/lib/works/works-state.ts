import type { Project, StorageResult } from "@previz/storage"

/**
 * My Works (PG-PS-003) view state. "로딩" is Next's `app/works/loading.tsx`
 * file-convention boundary, not a value this resolves to — by the time this
 * function runs, `listProjects` has already settled.
 */
export type WorksViewState =
  | { kind: "empty" }
  | { kind: "ready"; projects: Project[] }
  | { kind: "error" }

/**
 * Maps `listProjects`'s `StorageResult` to what `/works` renders. Pure so
 * the empty/ready/error branch is testable without Supabase
 * (`tests/works-state.test.ts`) — mirrors the pattern
 * `lib/share/token-state.ts` uses for the Share Viewer's `resolveShare`.
 */
export function resolveWorksViewState(
  result: StorageResult<Project[]>
): WorksViewState {
  if (!result.ok) return { kind: "error" }
  if (result.value.length === 0) return { kind: "empty" }
  return { kind: "ready", projects: sortProjectsByRecency(result.value) }
}

/**
 * F-PS-010 AC "최근 수정 순으로 목록이 표시된다." `listProjects` already
 * orders by `updated_at desc` at the query layer
 * (`packages/storage/src/project-store.ts`) — this is a second,
 * independently-testable guarantee at the UI boundary, so the acceptance
 * criterion doesn't rely solely on a query clause never regressing.
 */
export function sortProjectsByRecency<T extends { updatedAt: string }>(
  projects: readonly T[]
): T[] {
  return [...projects].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  )
}
