/**
 * F-PS-009 unlisted share link construction. Pure so it's testable without
 * `window.location` — the Share dialog (a client component) supplies
 * `window.location.origin` at call time; this module never reads globals
 * itself. The share viewer route is `/s/[token]` (`docs/specs/ia-screens.md`
 * IA-PS-040 / PG-PS-004).
 */
export function buildShareUrl(origin: string, token: string): string {
  const normalizedOrigin = origin.replace(/\/+$/, "")
  return `${normalizedOrigin}/s/${encodeURIComponent(token)}`
}
