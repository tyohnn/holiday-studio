/**
 * Shared base64url random-token minting. Used by both `../session.ts`
 * (`mintSessionId`, D-01) and `../project-store.ts` (`createShare`'s share
 * token).
 *
 * The `createShare` use is a deliberate workaround for a real bug found
 * while integration-testing this package: `shares.token` (see
 * `supabase/migrations/20260806073122_create_shares.sql`) defaults to
 * `encode(gen_random_bytes(24), 'base64url')`, but `'base64url'` as an
 * `encode()`/`decode()` argument was only added in PostgreSQL 18 — this
 * repo's local Supabase stack runs PostgreSQL 17.6 (confirmed with
 * `select version()`), so that column default currently fails on *every*
 * insert with `unrecognized encoding: "base64url"`. `createShare` never
 * relies on the DB default — it always supplies an explicit `token` on
 * insert (same 192-bit entropy, same base64url encoding, generated here
 * instead of in SQL), so the broken default is simply never invoked. See
 * the implementation report for the suggested migration-side fix
 * (downgrade to `'base64'` + strip padding/re-map characters, or pin
 * PostgreSQL 18).
 */

export function mintOpaqueToken(byteLength: number): string {
  const bytes = new Uint8Array(byteLength)
  globalThis.crypto.getRandomValues(bytes)

  let binary = ""
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  // `btoa` is a DOM-lib global, available in Node, Edge, and browsers alike.
  const base64 = btoa(binary)
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}
