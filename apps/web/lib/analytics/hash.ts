/**
 * `share_viewed`/`share_revoked`'s `share_id_hash` property must be a
 * sha256 hex digest of the raw share token, never the token itself
 * (`packages/analytics/src/events.ts`'s file header: "No raw share
 * token"). Pure Web Crypto (`crypto.subtle`, available in both the
 * Node.js and Edge runtimes Next.js Server Actions/Route Handlers can run
 * under) rather than `node:crypto`, so this has no Node-only runtime
 * assumption baked in.
 */
export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input)
  const digest = await crypto.subtle.digest("SHA-256", bytes)
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("")
}
