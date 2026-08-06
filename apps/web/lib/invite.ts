/**
 * Closed-alpha invite-code gate (D-01: "Closed alpha 게이트는 로그인이
 * 아니라 초대 코드(단일 서버 사이드 검증, 쿠키에 기록)로 처리한다").
 *
 * Deliberately framework-agnostic like `@previz/storage`'s `session.ts` —
 * no `next/headers` import here, so this stays trivially unit-testable.
 * `proxy.ts` and `app/invite/actions.ts` own the cookie plumbing.
 *
 * "Keep it simple and skippable in dev" (task spec): the gate is only
 * active when `PREVIZ_INVITE_CODE` is set to a non-empty value. Leave it
 * unset locally and every request passes through ungated.
 */

export const INVITE_COOKIE_NAME = "ps_invite_ok"
export const INVITE_COOKIE_VALUE = "1"

/** 30 days — an invite, once accepted, shouldn't need re-entry every session. */
export const INVITE_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 30

export function isInviteGateEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env
): boolean {
  return Boolean(env.PREVIZ_INVITE_CODE?.trim())
}

/**
 * Verifies a user-submitted code against `PREVIZ_INVITE_CODE`. Returns
 * `false` (not an error) both when the gate is disabled — nothing to check
 * against — and when the submitted code just doesn't match, so callers
 * can't accidentally leak *why* verification failed.
 */
export function verifyInviteCode(
  submitted: string,
  env: Readonly<Record<string, string | undefined>> = process.env
): boolean {
  const configured = env.PREVIZ_INVITE_CODE?.trim()
  if (!configured) return false
  return submitted.trim() === configured
}

export function hasInviteCookie(value: string | undefined): boolean {
  return value === INVITE_COOKIE_VALUE
}
