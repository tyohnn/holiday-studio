import { describe, expect, it, vi } from "vitest"
import { maxBounds } from "@previz/scene-graph/fixtures"
import { computeTotalFrames } from "../src/export"
import { encodePreviz } from "../src/capture/encode"
import { PrevizExportError } from "../src/capture/errors"
import { createFakeCamera, createFakeRenderer, createFakeVideoEncoderClass, FakeVideoFrame } from "./support/capture-doubles"

describe("US-PS-008 · encodePreviz — cancellation은 루프를 멈추고 graph를 손상시키지 않는다", () => {
  const totalFrames = computeTotalFrames(maxBounds.meta.totalDurationSec, maxBounds.meta.fps)

  it("US-PS-008 · aborting mid-export throws a typed PrevizExportError with reason 'cancelled'", async () => {
    const { gl } = createFakeRenderer()
    const camera = createFakeCamera()
    const VideoEncoder = createFakeVideoEncoderClass({ configSupported: true })
    const controller = new AbortController()

    const applyFrame = vi.fn((_frame, t: number) => {
      if (t >= 1) controller.abort()
    })

    await expect(
      encodePreviz({
        graph: maxBounds,
        gl,
        scene: {},
        camera,
        applyFrame,
        signal: controller.signal,
        env: {
          VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
          VideoFrame: FakeVideoFrame as unknown as typeof globalThis.VideoFrame,
        },
      })
    ).rejects.toMatchObject({ reason: "cancelled" })
  })

  it("US-PS-008 · cancellation stops the loop before all frames are processed", async () => {
    const { gl, renderCalls } = createFakeRenderer()
    const camera = createFakeCamera()
    const VideoEncoder = createFakeVideoEncoderClass({ configSupported: true })
    const controller = new AbortController()

    const applyFrame = vi.fn((_frame, t: number) => {
      if (t >= 1) controller.abort()
    })

    await encodePreviz({
      graph: maxBounds,
      gl,
      scene: {},
      camera,
      applyFrame,
      signal: controller.signal,
      env: {
        VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
        VideoFrame: FakeVideoFrame as unknown as typeof globalThis.VideoFrame,
      },
    }).catch(() => undefined)

    expect(renderCalls.length).toBeGreaterThan(0)
    expect(renderCalls.length).toBeLessThan(totalFrames)
  })

  it("US-PS-008 · a signal that is already aborted before the loop starts fails fast without rendering any frame", async () => {
    const { gl, renderCalls } = createFakeRenderer()
    const camera = createFakeCamera()
    const VideoEncoder = createFakeVideoEncoderClass({ configSupported: true })
    const controller = new AbortController()
    controller.abort()

    const error = await encodePreviz({
      graph: maxBounds,
      gl,
      scene: {},
      camera,
      applyFrame: vi.fn(),
      signal: controller.signal,
      env: {
        VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
        VideoFrame: FakeVideoFrame as unknown as typeof globalThis.VideoFrame,
      },
    }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(PrevizExportError)
    expect((error as PrevizExportError).reason).toBe("cancelled")
    expect(renderCalls).toHaveLength(0)
  })

  it("US-PS-008 · cancellation leaves the graph deep-equal to before the export started", async () => {
    const before = structuredClone(maxBounds)
    const { gl } = createFakeRenderer()
    const camera = createFakeCamera()
    const VideoEncoder = createFakeVideoEncoderClass({ configSupported: true })
    const controller = new AbortController()

    const applyFrame = vi.fn((_frame, t: number) => {
      if (t >= 1) controller.abort()
    })

    await encodePreviz({
      graph: maxBounds,
      gl,
      scene: {},
      camera,
      applyFrame,
      signal: controller.signal,
      env: {
        VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
        VideoFrame: FakeVideoFrame as unknown as typeof globalThis.VideoFrame,
      },
    }).catch(() => undefined)

    expect(maxBounds).toStrictEqual(before)
  })

  it("US-PS-008 · cancellation restores the renderer's on-screen size and camera aspect (finally-block cleanup runs even on throw)", async () => {
    const { gl, currentSize } = createFakeRenderer({ width: 400, height: 700 })
    const camera = createFakeCamera(400 / 700)
    const VideoEncoder = createFakeVideoEncoderClass({ configSupported: true })
    const controller = new AbortController()

    const applyFrame = vi.fn((_frame, t: number) => {
      if (t >= 1) controller.abort()
    })

    await encodePreviz({
      graph: maxBounds,
      gl,
      scene: {},
      camera,
      applyFrame,
      signal: controller.signal,
      env: {
        VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
        VideoFrame: FakeVideoFrame as unknown as typeof globalThis.VideoFrame,
      },
    }).catch(() => undefined)

    expect(currentSize()).toStrictEqual({ x: 400, y: 700 })
    expect(camera.aspect).toBeCloseTo(400 / 700)
  })
})
