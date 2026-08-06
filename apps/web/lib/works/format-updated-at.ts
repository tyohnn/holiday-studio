const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS
const WEEK_MS = 7 * DAY_MS

/**
 * F-PS-010 "최근 변경" — a short relative label for a project's
 * `updated_at`. `now` is an explicit (defaulted, but overridable) parameter
 * rather than reading `Date.now()` internally, so this stays deterministic
 * and unit-testable (AGENTS.md 개발 규율: "시간·난수·네트워크에 의존하면
 * 주입 가능한 형태로 바꾼다").
 */
export function formatUpdatedAt(updatedAt: string, now: Date = new Date()): string {
  const updated = new Date(updatedAt)
  const diffMs = Math.max(now.getTime() - updated.getTime(), 0)

  if (diffMs < MINUTE_MS) return "방금 전"
  if (diffMs < HOUR_MS) return `${Math.floor(diffMs / MINUTE_MS)}분 전`
  if (diffMs < DAY_MS) return `${Math.floor(diffMs / HOUR_MS)}시간 전`
  if (diffMs < WEEK_MS) return `${Math.floor(diffMs / DAY_MS)}일 전`

  return updated.toLocaleDateString("ko-KR", {
    year: "numeric",
    month: "short",
    day: "numeric",
  })
}
