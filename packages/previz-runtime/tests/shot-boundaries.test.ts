import { describe, expect, it } from "vitest"
import { alleyEncounter, maxBounds } from "@previz/scene-graph/fixtures"
import { evaluate } from "../src/evaluate.js"

const EPSILON = 1e-6

describe("F-PS-003 · 샷 경계 — t가 샷 경계 직전/직후에서 올바른 shotIndex를 낸다", () => {
  it("F-PS-003 · alley-encounter: shot boundaries at t=3 and t=6 resolve to the correct shotIndex just before/after", () => {
    // shot_1: [0,3), shot_2: [3,6), shot_3: [6,9]
    expect(evaluate(alleyEncounter, 3 - EPSILON).shotIndex).toBe(0)
    expect(evaluate(alleyEncounter, 3).shotIndex).toBe(1)
    expect(evaluate(alleyEncounter, 3 + EPSILON).shotIndex).toBe(1)

    expect(evaluate(alleyEncounter, 6 - EPSILON).shotIndex).toBe(1)
    expect(evaluate(alleyEncounter, 6).shotIndex).toBe(2)
    expect(evaluate(alleyEncounter, 6 + EPSILON).shotIndex).toBe(2)
  })

  it("F-PS-003 · max-bounds: shot boundaries at t=5 and t=10 resolve to the correct shotIndex just before/after", () => {
    expect(evaluate(maxBounds, 5 - EPSILON).shotIndex).toBe(0)
    expect(evaluate(maxBounds, 5).shotIndex).toBe(1)
    expect(evaluate(maxBounds, 5 + EPSILON).shotIndex).toBe(1)

    expect(evaluate(maxBounds, 10 - EPSILON).shotIndex).toBe(1)
    expect(evaluate(maxBounds, 10).shotIndex).toBe(2)
    expect(evaluate(maxBounds, 10 + EPSILON).shotIndex).toBe(2)
  })

  it("F-PS-003 · t === meta.totalDurationSec stays in range (last shot, shotLocalT clamped to its durationSec)", () => {
    const duration = alleyEncounter.meta.totalDurationSec
    const frame = evaluate(alleyEncounter, duration)
    expect(frame.t).toBe(duration)
    expect(frame.shotIndex).toBe(alleyEncounter.shots.length - 1)
    const lastShot = alleyEncounter.shots[alleyEncounter.shots.length - 1]
    expect(lastShot).toBeDefined()
    expect(frame.shotLocalT).toBeCloseTo(lastShot?.durationSec ?? -1, 10)
  })

  it("F-PS-003 · t beyond meta.totalDurationSec is clamped, not out of range", () => {
    const duration = alleyEncounter.meta.totalDurationSec
    const atDuration = evaluate(alleyEncounter, duration)
    const beyond = evaluate(alleyEncounter, duration + 100)
    expect(beyond).toStrictEqual(atDuration)
  })

  it("F-PS-003 · t before 0 is clamped, not out of range", () => {
    const atZero = evaluate(alleyEncounter, 0)
    const negative = evaluate(alleyEncounter, -5)
    expect(negative).toStrictEqual(atZero)
  })
})
