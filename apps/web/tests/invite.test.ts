import { describe, expect, it } from "vitest"

import {
  hasInviteCookie,
  isInviteGateEnabled,
  verifyInviteCode,
} from "@/lib/invite"

describe("D-01 · closed-alpha invite gate", () => {
  it("D-01 · gate is disabled (skippable in dev) when PREVIZ_INVITE_CODE is unset", () => {
    expect(isInviteGateEnabled({})).toBe(false)
    expect(isInviteGateEnabled({ PREVIZ_INVITE_CODE: "" })).toBe(false)
    expect(isInviteGateEnabled({ PREVIZ_INVITE_CODE: "   " })).toBe(false)
  })

  it("D-01 · gate is enabled once PREVIZ_INVITE_CODE is a non-empty value", () => {
    expect(isInviteGateEnabled({ PREVIZ_INVITE_CODE: "letmein" })).toBe(true)
  })

  it("D-01 · verifyInviteCode never passes while the gate is disabled, even for an empty submission", () => {
    expect(verifyInviteCode("", {})).toBe(false)
    expect(verifyInviteCode("anything", {})).toBe(false)
  })

  it("D-01 · verifyInviteCode matches the exact configured code (trimmed) and rejects anything else", () => {
    const env = { PREVIZ_INVITE_CODE: "letmein" }
    expect(verifyInviteCode("letmein", env)).toBe(true)
    expect(verifyInviteCode("  letmein  ", env)).toBe(true)
    expect(verifyInviteCode("LETMEIN", env)).toBe(false)
    expect(verifyInviteCode("wrong", env)).toBe(false)
    expect(verifyInviteCode("", env)).toBe(false)
  })

  it("D-01 · hasInviteCookie only accepts the exact minted cookie value", () => {
    expect(hasInviteCookie("1")).toBe(true)
    expect(hasInviteCookie("0")).toBe(false)
    expect(hasInviteCookie(undefined)).toBe(false)
  })
})
