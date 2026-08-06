/**
 * Anonymous session id helper (D-01, `ps_sid`). Framework-agnostic on
 * purpose: this file must not import `next/headers` or anything else
 * cookie-shaped — reading/writing the `ps_sid` cookie is the app's job.
 * This module only knows how to mint an opaque, unguessable id and how to
 * validate one that showed up in a cookie header.
 *
 * Uses the Web Crypto API (`globalThis.crypto`, via `./internal/opaque-token.js`)
 * rather than `node:crypto` so the same code works unmodified under Node,
 * the Next.js Edge runtime, and a browser test environment — all of them
 * expose `crypto.getRandomValues`.
 */

import { mintOpaqueToken } from "./internal/opaque-token.js"

const SESSION_ID_BYTES = 24 // 192 bits, matching the shares.token entropy (supabase/migrations).
const BASE64URL_PATTERN = /^[A-Za-z0-9_-]+$/

/**
 * Mints a new opaque `ps_sid` value. Callers are responsible for storing it
 * in an `httpOnly` cookie (D-01) — this function has no knowledge of
 * cookies, requests, or responses.
 */
export function mintSessionId(): string {
  return mintOpaqueToken(SESSION_ID_BYTES)
}

/**
 * Validates that `value` is shaped like a `ps_sid` this module could have
 * minted — a non-empty, length-bounded base64url string. This is a format
 * check only; it does not (and cannot) confirm the id was actually issued
 * by this app or that a project owned by it still exists. Use this to
 * reject obviously-malformed cookie values before passing them to
 * `ProjectStore` methods as `ownerSessionId`.
 */
export function isValidSessionId(value: unknown): value is string {
  if (typeof value !== "string") return false
  if (value.length < 16 || value.length > 128) return false
  return BASE64URL_PATTERN.test(value)
}
