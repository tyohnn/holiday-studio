import { describe, expect, it } from "vitest"

import { isValidSessionId, mintSessionId } from "../src/session.js"

// Pure unit tests — no DB, no `beforeAll(ensureStackReachable)`. D-01.

describe("mintSessionId", () => {
  it("D-01 · mints a base64url opaque id with no padding/plus/slash characters", () => {
    const id = mintSessionId()
    expect(id).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(id.length).toBeGreaterThanOrEqual(16)
  })

  it("D-01 · mints unguessably distinct ids across calls", () => {
    const ids = new Set(Array.from({ length: 50 }, () => mintSessionId()))
    expect(ids.size).toBe(50)
  })
})

describe("isValidSessionId", () => {
  it("D-01 · accepts a freshly minted id", () => {
    expect(isValidSessionId(mintSessionId())).toBe(true)
  })

  it("D-01 · rejects non-string values", () => {
    expect(isValidSessionId(undefined)).toBe(false)
    expect(isValidSessionId(null)).toBe(false)
    expect(isValidSessionId(42)).toBe(false)
    expect(isValidSessionId({})).toBe(false)
  })

  it("D-01 · rejects the empty string and other too-short values", () => {
    expect(isValidSessionId("")).toBe(false)
    expect(isValidSessionId("short")).toBe(false)
  })

  it("D-01 · rejects values with characters outside the base64url alphabet", () => {
    const tampered = `${mintSessionId()}/../../etc/passwd`
    expect(isValidSessionId(tampered)).toBe(false)
    expect(isValidSessionId("not valid because of spaces and !!!")).toBe(false)
  })
})
