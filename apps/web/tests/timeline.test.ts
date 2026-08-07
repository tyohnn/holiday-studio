import { describe, expect, it } from "vitest"
import { alleyEncounter, singleActorMonologue } from "@previz/scene-graph/fixtures"

import {
  cursorRatioToTime,
  formatTimecode,
  resolvePlayStartTime,
  shotIndexAtTime,
  timeToCursorRatio,
  totalDurationFromShots,
} from "@/lib/studio/timeline"

const EPSILON = 1e-6

describe("F-PS-004 · shot lookup at a given t", () => {
  it("F-PS-004 · alley-encounter: shot boundaries at t=3 and t=6 resolve just before/after like evaluate() does", () => {
    // shot_1: [0,3), shot_2: [3,6), shot_3: [6,9]
    const shots = alleyEncounter.shots

    expect(shotIndexAtTime(shots, 3 - EPSILON)).toBe(0)
    expect(shotIndexAtTime(shots, 3)).toBe(1)
    expect(shotIndexAtTime(shots, 3 + EPSILON)).toBe(1)

    expect(shotIndexAtTime(shots, 6 - EPSILON)).toBe(1)
    expect(shotIndexAtTime(shots, 6)).toBe(2)
    expect(shotIndexAtTime(shots, 6 + EPSILON)).toBe(2)
  })

  it("F-PS-004 · t === total duration stays in range (resolves to the last shot, not out of bounds)", () => {
    const shots = alleyEncounter.shots
    const total = totalDurationFromShots(shots)
    expect(total).toBe(alleyEncounter.meta.totalDurationSec)
    expect(shotIndexAtTime(shots, total)).toBe(shots.length - 1)
  })

  it("F-PS-004 · t beyond total duration clamps to the last shot instead of throwing or going out of range", () => {
    const shots = alleyEncounter.shots
    expect(shotIndexAtTime(shots, totalDurationFromShots(shots) + 100)).toBe(shots.length - 1)
  })

  it("F-PS-004 · negative t clamps to the first shot", () => {
    expect(shotIndexAtTime(alleyEncounter.shots, -5)).toBe(0)
  })

  it("F-PS-004 · a single-shot graph always resolves to shot 0 within its range", () => {
    const shots = singleActorMonologue.shots
    expect(shots.length).toBe(1)
    expect(shotIndexAtTime(shots, 0)).toBe(0)
    expect(shotIndexAtTime(shots, shots[0]!.durationSec)).toBe(0)
  })

  it("F-PS-004 · an empty shot list resolves to 0 rather than throwing", () => {
    expect(shotIndexAtTime([], 2)).toBe(0)
  })
})

describe("F-PS-004 · cursor↔time mapping", () => {
  it("F-PS-004 · timeToCursorRatio and cursorRatioToTime are inverses across the duration", () => {
    const total = 9
    for (const t of [0, 2.25, 4.5, 6.75, 9]) {
      const ratio = timeToCursorRatio(t, total)
      expect(cursorRatioToTime(ratio, total)).toBeCloseTo(t, 10)
    }
  })

  it("F-PS-004 · timeToCursorRatio clamps out-of-range t into [0, 1]", () => {
    expect(timeToCursorRatio(-5, 10)).toBe(0)
    expect(timeToCursorRatio(15, 10)).toBe(1)
  })

  it("F-PS-004 · cursorRatioToTime clamps out-of-range ratios into [0, totalDurationSec]", () => {
    expect(cursorRatioToTime(-0.5, 10)).toBe(0)
    expect(cursorRatioToTime(1.5, 10)).toBe(10)
  })

  it("F-PS-004 · a zero-duration timeline maps everything to 0 instead of NaN/Infinity", () => {
    expect(timeToCursorRatio(3, 0)).toBe(0)
    expect(cursorRatioToTime(0.5, 0)).toBe(0)
  })
})

describe("F-PS-004 · replay after end (US-PS-003 \"끝에서 다시 재생할 수 있다\")", () => {
  it("F-PS-004 · pressing play exactly at the end restarts from 0", () => {
    expect(resolvePlayStartTime(9, 9)).toBe(0)
  })

  it("F-PS-004 · pressing play past the end (defensive clamp) also restarts from 0", () => {
    expect(resolvePlayStartTime(12, 9)).toBe(0)
  })

  it("F-PS-004 · pressing play mid-timeline resumes from the current position, not from 0", () => {
    expect(resolvePlayStartTime(4.2, 9)).toBe(4.2)
  })

  it("F-PS-004 · pressing play at t=0 stays at 0", () => {
    expect(resolvePlayStartTime(0, 9)).toBe(0)
  })
})

describe("F-PS-004 · current time / total time readouts", () => {
  it("F-PS-004 · formatTimecode renders minutes:seconds.tenths", () => {
    expect(formatTimecode(0)).toBe("0:00.0")
    expect(formatTimecode(3.2)).toBe("0:03.2")
    expect(formatTimecode(9)).toBe("0:09.0")
    expect(formatTimecode(65.4)).toBe("1:05.4")
  })

  it("F-PS-004 · formatTimecode never renders a negative readout", () => {
    expect(formatTimecode(-2)).toBe("0:00.0")
  })
})
