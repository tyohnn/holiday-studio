// No `import "server-only"` guard here on purpose: that package is not a
// declared dependency of `apps/web` (checked — not even hoisted into
// `apps/web/node_modules` under pnpm's strict linking), and the task's
// hard constraints forbid `pnpm add`. This module already only imports
// `next/headers` (server-only by construction — `cookies()` throws if
// called from client code) and `@previz/storage`, which enforces its own
// server-only-ness at runtime (`server-only-guard.ts`). Anything that
// imports this file into a client bundle fails the same way those two
// already would.
import { cookies } from "next/headers"
import { isValidSessionId, mintSessionId } from "@previz/storage"

/**
 * Anonymous session cookie (D-01, `docs/architecture/00-decisions.md`).
 * `@previz/storage` exports `mintSessionId`/`isValidSessionId` but is
 * deliberately framework-agnostic (see its `session.ts` file header) — the
 * cookie itself (name, httpOnly, lifetime) is this app's concern, not the
 * package's.
 *
 * `proxy.ts` mints this cookie defensively on every request so it's
 * present by the time a Server Component reads it. `requireSessionId`
 * below is the fallback for Server Actions / Route Handlers, which *can*
 * call `cookies().set()` (proxy runs before them, but a client with
 * cookies disabled, or a request that bypassed proxy's Set-Cookie for some
 * reason, still gets a working session here).
 */
export const SESSION_COOKIE_NAME = "ps_sid"

/** 1 year — D-01 has no login, so this cookie is the only handle a session has on its projects. */
export const SESSION_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 365

/**
 * Read-only lookup for Server Components (`cookies().set()` is not legal
 * there — see `next/headers`'s docs). Returns `null` if there is no valid
 * `ps_sid` cookie yet (e.g. proxy's Set-Cookie hasn't round-tripped to the
 * browser yet on a very first request).
 */
export async function readSessionId(): Promise<string | null> {
  const store = await cookies()
  const value = store.get(SESSION_COOKIE_NAME)?.value
  return value && isValidSessionId(value) ? value : null
}

/**
 * Server Actions / Route Handlers only — mints and persists a `ps_sid`
 * cookie if one isn't already present. Safe to call unconditionally; it's
 * a no-op (besides the read) when a valid cookie already exists.
 */
export async function requireSessionId(): Promise<string> {
  const store = await cookies()
  const existing = store.get(SESSION_COOKIE_NAME)?.value
  if (existing && isValidSessionId(existing)) return existing

  const minted = mintSessionId()
  store.set(SESSION_COOKIE_NAME, minted, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_COOKIE_MAX_AGE_SECONDS,
  })
  return minted
}
