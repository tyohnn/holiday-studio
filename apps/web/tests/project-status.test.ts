import { describe, expect, it } from "vitest"

import { presentProjectStatus } from "@/lib/works/project-status"

describe("F-PS-010 · presentProjectStatus", () => {
  it("F-PS-010 · draft, ready, failed 상태를 서로 다른 라벨·배지로 구분한다", () => {
    const draft = presentProjectStatus("draft")
    const ready = presentProjectStatus("ready")
    const failed = presentProjectStatus("failed")

    // Three distinct states must render three distinct presentations —
    // never color/variant alone collapsing two states together.
    const labels = new Set([draft.label, ready.label, failed.label])
    const variants = new Set([draft.badgeVariant, ready.badgeVariant, failed.badgeVariant])
    expect(labels.size).toBe(3)
    expect(variants.size).toBe(3)
  })

  it("F-PS-010 · failed uses the destructive badge variant", () => {
    expect(presentProjectStatus("failed").badgeVariant).toBe("destructive")
  })
})
