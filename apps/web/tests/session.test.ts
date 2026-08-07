import { beforeEach, describe, expect, it, vi } from "vitest"
import { isValidSessionId } from "@previz/storage"

// `lib/session.ts` only calls `cookies().get(name)` / `cookies().set(name, value, options)`
// — this fake matches that surface without pulling in a real Next.js
// request context.
type SetCall = { name: string; value: string; options?: Record<string, unknown> }

function makeCookieStore(initial?: { name: string; value: string }) {
  const sets: SetCall[] = []
  let current = initial

  const store = {
    get(name: string) {
      if (current && current.name === name) return { name, value: current.value }
      return undefined
    },
    set(name: string, value: string, options?: Record<string, unknown>) {
      current = { name, value }
      sets.push({ name, value, options })
    },
  }
  return { store, sets, getCurrent: () => current }
}

const cookiesMock = vi.fn()
vi.mock("next/headers", () => ({
  cookies: () => cookiesMock(),
}))

describe("D-01 · anonymous ps_sid session cookie", () => {
  beforeEach(() => {
    cookiesMock.mockReset()
  })

  it("D-01 · requireSessionId mints and persists a new cookie when none exists", async () => {
    const { store, sets } = makeCookieStore()
    cookiesMock.mockResolvedValue(store)

    const { requireSessionId, SESSION_COOKIE_NAME } = await import("@/lib/session")
    const sid = await requireSessionId()

    expect(isValidSessionId(sid)).toBe(true)
    expect(sets).toHaveLength(1)
    expect(sets[0]!.name).toBe(SESSION_COOKIE_NAME)
    expect(sets[0]!.value).toBe(sid)
    expect(sets[0]!.options).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" })
  })

  it("D-01 · requireSessionId reuses an existing valid cookie instead of minting a new one", async () => {
    const existing = "a".repeat(32)
    const { store, sets } = makeCookieStore({ name: "ps_sid", value: existing })
    cookiesMock.mockResolvedValue(store)

    const { requireSessionId } = await import("@/lib/session")
    const sid = await requireSessionId()

    expect(sid).toBe(existing)
    expect(sets).toHaveLength(0)
  })

  it("D-01 · requireSessionId re-mints when the existing cookie is malformed (not a valid ps_sid shape)", async () => {
    // `isValidSessionId` is a base64url format check — too short, and a
    // character outside `[A-Za-z0-9_-]`, both make this fail it.
    const malformed = "bad!"
    const { store, sets } = makeCookieStore({ name: "ps_sid", value: malformed })
    cookiesMock.mockResolvedValue(store)

    const { requireSessionId } = await import("@/lib/session")
    const sid = await requireSessionId()

    expect(isValidSessionId(sid)).toBe(true)
    expect(sid).not.toBe(malformed)
    expect(sets).toHaveLength(1)
  })

  it("D-01 · readSessionId returns null (not a mint) when no valid cookie exists — Server Components can't set cookies", async () => {
    const { store } = makeCookieStore()
    cookiesMock.mockResolvedValue(store)

    const { readSessionId } = await import("@/lib/session")
    expect(await readSessionId()).toBeNull()
  })

  it("D-01 · readSessionId returns the existing valid cookie without mutating it", async () => {
    const existing = "b".repeat(32)
    const { store, sets } = makeCookieStore({ name: "ps_sid", value: existing })
    cookiesMock.mockResolvedValue(store)

    const { readSessionId } = await import("@/lib/session")
    expect(await readSessionId()).toBe(existing)
    expect(sets).toHaveLength(0)
  })
})
