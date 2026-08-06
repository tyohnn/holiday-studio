import { describe, expect, it } from "vitest"
import { singleActorMonologue } from "@previz/scene-graph/fixtures"
import { evaluate } from "../src/evaluate.js"
import { computeTotalFrames, frameTimeSec, iterateFrameTimes, renderFrames } from "../src/export.js"

describe("§6 · export 경로 — 오프라인 프레임 스테퍼는 순수한 t 이터레이터다", () => {
  it("computeTotalFrames matches ceil(totalDurationSec * fps)", () => {
    expect(computeTotalFrames(5, 24)).toBe(120)
    expect(computeTotalFrames(5.01, 24)).toBe(121)
  })

  it("iterateFrameTimes yields exactly f/fps for f in [0, totalFrames)", () => {
    const times = iterateFrameTimes(1, 24)
    expect(times).toHaveLength(24)
    for (let f = 0; f < 24; f++) {
      expect(times[f]).toBe(frameTimeSec(f, 24))
    }
  })

  it("renderFrames steps through f/fps in order and reports the correct totalFrames", async () => {
    const graph = singleActorMonologue
    const fps = graph.meta.fps
    const expectedTotalFrames = computeTotalFrames(graph.meta.totalDurationSec, fps)

    const seenTimes: number[] = []
    const seenFrameIndices: number[] = []
    let seenTotalFrames = -1

    await renderFrames(graph, (frame, frameIndex, totalFrames) => {
      seenTimes.push(frame.t)
      seenFrameIndices.push(frameIndex)
      seenTotalFrames = totalFrames
    })

    expect(seenTotalFrames).toBe(expectedTotalFrames)
    expect(seenFrameIndices).toStrictEqual(Array.from({ length: expectedTotalFrames }, (_, i) => i))
    expect(seenTimes).toStrictEqual(iterateFrameTimes(graph.meta.totalDurationSec, fps))
  })

  it("renderFrames' frames are deep-equal to calling evaluate() directly at the same t (same function, not a copy)", async () => {
    const graph = singleActorMonologue
    const viaExport: unknown[] = []

    await renderFrames(graph, (frame) => {
      viaExport.push(frame)
    })

    const directTimes = iterateFrameTimes(graph.meta.totalDurationSec, graph.meta.fps)
    const direct = directTimes.map((t) => evaluate(graph, t))

    expect(viaExport).toStrictEqual(direct)
  })

  it("renderFrames awaits an async onFrame callback before advancing (frames are not run concurrently)", async () => {
    const graph = singleActorMonologue
    const order: string[] = []
    await renderFrames(
      graph,
      async (_frame, frameIndex) => {
        order.push(`start-${frameIndex}`)
        await new Promise((resolve) => setTimeout(resolve, 0))
        order.push(`end-${frameIndex}`)
      },
      { fps: 4 }
    )
    for (let f = 0; f < order.length / 2; f++) {
      expect(order[f * 2]).toBe(`start-${f}`)
      expect(order[f * 2 + 1]).toBe(`end-${f}`)
    }
  })
})
