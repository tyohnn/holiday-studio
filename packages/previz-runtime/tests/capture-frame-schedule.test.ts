import { describe, expect, it } from "vitest"
import { maxBounds } from "@previz/scene-graph/fixtures"
import { computeTotalFrames, frameTimeSec, iterateFrameTimes } from "../src/export"
import { EXPORT_FPS_DEFAULT, EXPORT_HEIGHT, EXPORT_WIDTH } from "../src/capture/constants"

/**
 * D-02 / F-PS-008: the capture loop steps `t = f / fps` for `f` in
 * `[0, ceil(totalDurationSec * fps))`. This reuses `../export.ts`'s
 * existing pure stepper (no DOM, no WebCodecs — runs in plain Node) and
 * pins the exact numbers the export module is built on: 1080x1920/24fps,
 * and the 15s-at-24fps case explicitly called out in the task.
 */
describe("US-PS-008 · 캡처 프레임 스케줄은 정확하고 결정론적이다", () => {
  it("US-PS-008 · a 15s scene at 24fps yields exactly 360 frames", () => {
    expect(computeTotalFrames(15, 24)).toBe(360)
    expect(iterateFrameTimes(15, 24)).toHaveLength(360)
  })

  it("US-PS-008 · maxBounds fixture (totalDurationSec=15, fps=24) yields exactly 360 frames via the real graph.meta values", () => {
    expect(maxBounds.meta.totalDurationSec).toBe(15)
    expect(maxBounds.meta.fps).toBe(24)
    const total = computeTotalFrames(maxBounds.meta.totalDurationSec, maxBounds.meta.fps)
    expect(total).toBe(360)
    expect(iterateFrameTimes(maxBounds.meta.totalDurationSec, maxBounds.meta.fps)).toHaveLength(360)
  })

  it("US-PS-008 · the first frame is always t=0 and the last frame is (totalFrames-1)/fps, never totalDurationSec itself", () => {
    for (const [durationSec, fps] of [
      [5, 24],
      [8, 24],
      [15, 24],
    ] as const) {
      const times = iterateFrameTimes(durationSec, fps)
      expect(times[0]).toBe(0)
      const last = times[times.length - 1]
      expect(last).toBe((times.length - 1) / fps)
      // The last frame's t must never reach or exceed totalDurationSec —
      // otherwise `evaluate` would be asked to sample past the graph's end.
      expect(last).toBeLessThan(durationSec)
    }
  })

  it("US-PS-008 · frame times are exactly f/fps, in order, for every f in [0, totalFrames)", () => {
    const durationSec = 8
    const fps = 24
    const times = iterateFrameTimes(durationSec, fps)
    times.forEach((t, f) => {
      expect(t).toBe(frameTimeSec(f, fps))
    })
  })

  it("US-PS-008 · export geometry constants match D-02 exactly: 1080x1920, 24fps default", () => {
    expect(EXPORT_WIDTH).toBe(1080)
    expect(EXPORT_HEIGHT).toBe(1920)
    expect(EXPORT_FPS_DEFAULT).toBe(24)
  })
})
