import { NextResponse } from "next/server"
import type { NextRequest } from "next/server"
import { isValidSessionId, mintSessionId } from "@previz/storage"

import {
  SESSION_COOKIE_MAX_AGE_SECONDS,
  SESSION_COOKIE_NAME,
} from "@/lib/session"
import {
  INVITE_COOKIE_NAME,
  hasInviteCookie,
  isInviteGateEnabled,
} from "@/lib/invite"

/**
 * Anonymous session (D-01) + closed-alpha invite gate, applied before any
 * route renders.
 *
 * Session: proxy mints `ps_sid` defensively on every request that doesn't
 * already carry a valid one, so Server Components downstream (which can
 * only *read* cookies, never set them — see `lib/session.ts`) reliably see
 * one from the second request onward. The very first request in a browser
 * session still renders once without it; nothing in this milestone needs
 * `ps_sid` to render the Compose page itself, only the submit action that
 * follows it (by which point the browser has stored the cookie proxy set
 * on the first response).
 *
 * Invite gate: only active when `PREVIZ_INVITE_CODE` is set
 * (`isInviteGateEnabled`) — unset in local dev, so this is a no-op there
 * ("skippable in dev" per the task spec). When enabled, any request
 * without a valid `ps_invite_ok` cookie is redirected to `/invite`.
 */
export function proxy(request: NextRequest): NextResponse {
  const { pathname } = request.nextUrl

  const existingSid = request.cookies.get(SESSION_COOKIE_NAME)?.value
  const needsSid = !existingSid || !isValidSessionId(existingSid)

  const gateEnabled = isInviteGateEnabled()
  const isInviteRoute = pathname === "/invite" || pathname.startsWith("/invite/")
  const hasInvite = hasInviteCookie(request.cookies.get(INVITE_COOKIE_NAME)?.value)

  const response =
    gateEnabled && !hasInvite && !isInviteRoute
      ? NextResponse.redirect(new URL("/invite", request.url))
      : NextResponse.next()

  if (needsSid) {
    response.cookies.set(SESSION_COOKIE_NAME, mintSessionId(), {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: SESSION_COOKIE_MAX_AGE_SECONDS,
    })
  }

  return response
}

export const config = {
  matcher: [
    // Everything except static assets and Workflow DevKit's internal
    // paths — the Workflow Next.js guide explicitly calls out excluding
    // `.well-known/workflow/*` so proxy never intercepts its internal
    // `POST /.well-known/workflow/v1/flow` calls (would otherwise surface
    // as "[local world] Queue operation failed" errors).
    "/((?!_next/static|_next/image|favicon.ico|\\.well-known/workflow/).*)",
  ],
}
