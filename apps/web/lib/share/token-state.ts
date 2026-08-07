import type { ResolvedShare, StorageResult } from "@previz/storage"

/**
 * Share Viewer (`/s/[token]`, PG-PS-004 / F-PS-009) view state. Pure
 * mapping from `resolveShare`'s `StorageResult` so the branch is testable
 * without Supabase (`tests/token-state.test.ts`).
 *
 * F-PS-009 예외 처리: "잘못된 token, revoked token, 삭제된 project"는 방문자
 * 관점에서 전부 동일한 안전한 오류 화면이어야 한다
 * (`resolveShare`'s own doc comment: "Unknown token and revoked token look
 * identical to a visitor... visitors must not be able to distinguish the
 * two"). A `StorageResult` failure (a `db_error`/`invalid_row`/`not_found`
 * from a dangling project/version row) collapses into the exact same
 * `"invalid"` state here — never a distinct error message that would leak
 * which failure mode occurred.
 */
export type ShareViewState =
  | { kind: "invalid" }
  | { kind: "active"; share: ResolvedShare }

export function resolveShareViewState(
  result: StorageResult<ResolvedShare | null>
): ShareViewState {
  if (!result.ok) return { kind: "invalid" }
  if (!result.value) return { kind: "invalid" }
  return { kind: "active", share: result.value }
}
