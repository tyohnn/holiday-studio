import { describe, expect, it } from "vitest"

import { formatUpdatedAt } from "@/lib/works/format-updated-at"

const NOW = new Date("2026-08-07T12:00:00.000Z")

describe("F-PS-010 · formatUpdatedAt", () => {
  it("F-PS-010 · seconds-old timestamps read as 방금 전", () => {
    expect(formatUpdatedAt("2026-08-07T11:59:50.000Z", NOW)).toBe("방금 전")
  })

  it("F-PS-010 · minutes-old timestamps read as N분 전", () => {
    expect(formatUpdatedAt("2026-08-07T11:45:00.000Z", NOW)).toBe("15분 전")
  })

  it("F-PS-010 · hours-old timestamps read as N시간 전", () => {
    expect(formatUpdatedAt("2026-08-07T09:00:00.000Z", NOW)).toBe("3시간 전")
  })

  it("F-PS-010 · day-old timestamps read as N일 전", () => {
    expect(formatUpdatedAt("2026-08-05T12:00:00.000Z", NOW)).toBe("2일 전")
  })

  it("F-PS-010 · timestamps older than a week fall back to a calendar date", () => {
    const result = formatUpdatedAt("2026-07-01T12:00:00.000Z", NOW)
    expect(result).not.toMatch(/전$/)
    expect(result.length).toBeGreaterThan(0)
  })
})
