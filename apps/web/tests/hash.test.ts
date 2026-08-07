import { describe, expect, it } from "vitest"
import { sha256Hex } from "@/lib/analytics/hash"

/**
 * `share_id_hash` (F-PS-011) must be a sha256 hex digest of the raw share
 * token — never the token itself. Verified against a known-answer vector
 * (`shasum -a 256`) rather than re-deriving the digest with the same
 * algorithm under test.
 */
describe("F-PS-011 · sha256Hex", () => {
  it("matches the known sha256 digest of a fixed input", async () => {
    expect(await sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    )
  })

  it("produces a lowercase 64-hex-char digest — the exact shape ShareIdHashSchema requires", async () => {
    const hash = await sha256Hex("some-unguessable-share-token")
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
  })

  it("never returns the raw input", async () => {
    const token = "tok_abc123"
    expect(await sha256Hex(token)).not.toBe(token)
  })

  it("is deterministic — the same input always hashes to the same digest", async () => {
    const a = await sha256Hex("same-token")
    const b = await sha256Hex("same-token")
    expect(a).toBe(b)
  })

  it("different tokens hash to different digests", async () => {
    const a = await sha256Hex("token-a")
    const b = await sha256Hex("token-b")
    expect(a).not.toBe(b)
  })
})
