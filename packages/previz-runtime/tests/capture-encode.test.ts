import { describe, expect, it, vi } from "vitest"
import { singleActorMonologue } from "@previz/scene-graph/fixtures"
import { computeTotalFrames } from "../src/export"
import { encodePreviz } from "../src/capture/encode"
import { AVC1_CODEC, EXPORT_HEIGHT, EXPORT_WIDTH } from "../src/capture/constants"
import {
  createFakeCamera,
  createFakeRenderer,
  createFakeVideoEncoderClass,
  FakeVideoFrame,
} from "./support/capture-doubles"

/**
 * Full `encodePreviz` webcodecs loop, driven entirely by fakes
 * (`tests/support/capture-doubles.ts`) — no GPU, no real browser. The
 * `Muxer`/`ArrayBufferTarget` are the *real* `mp4-muxer` exports (not
 * faked): only the WebCodecs boundary (`VideoEncoder`/`VideoFrame`) and the
 * three.js renderer/camera are doubled, so the muxing wiring itself is
 * exercised for real.
 */
describe("US-PS-008 · encodePreviz — webcodecs 경로가 전체 루프를 정확히 수행한다", () => {
  const totalFrames = computeTotalFrames(singleActorMonologue.meta.totalDurationSec, singleActorMonologue.meta.fps)

  function setup() {
    const { gl, renderCalls, currentSize } = createFakeRenderer({ width: 800, height: 600 })
    const camera = createFakeCamera(800 / 600)
    const VideoEncoder = createFakeVideoEncoderClass({ configSupported: true })
    const applyFrame = vi.fn()
    return { gl, renderCalls, currentSize, camera, VideoEncoder, applyFrame }
  }

  it("US-PS-008 · renders exactly totalFrames times and produces a non-empty mp4 Blob", async () => {
    const { gl, renderCalls, camera, VideoEncoder, applyFrame } = setup()

    const result = await encodePreviz({
      graph: singleActorMonologue,
      gl,
      scene: { marker: "scene" },
      camera,
      applyFrame,
      env: {
        VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
        VideoFrame: FakeVideoFrame as unknown as typeof globalThis.VideoFrame,
      },
    })

    expect(renderCalls).toHaveLength(totalFrames)
    expect(applyFrame).toHaveBeenCalledTimes(totalFrames)
    expect(result.format).toBe("mp4")
    expect(result.blob).toBeInstanceOf(Blob)
    expect(result.blob.size).toBeGreaterThan(0)
    expect(result.sidecar.codec).toBe(AVC1_CODEC)
  })

  it("US-PS-008 · applyFrame is called with the same t sequence renderFrames/iterateFrameTimes would produce, in order", async () => {
    const { gl, camera, VideoEncoder, applyFrame } = setup()

    await encodePreviz({
      graph: singleActorMonologue,
      gl,
      scene: {},
      camera,
      applyFrame,
      env: {
        VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
        VideoFrame: FakeVideoFrame as unknown as typeof globalThis.VideoFrame,
      },
    })

    const seenTimes = applyFrame.mock.calls.map(([, t]) => t as number)
    const fps = singleActorMonologue.meta.fps
    const expected = Array.from({ length: totalFrames }, (_, f) => f / fps)
    expect(seenTimes).toStrictEqual(expected)
  })

  it("US-PS-008 · resolution is forced to 1080x1920 during export and restored to the original size afterward, independent of the on-screen canvas", async () => {
    const { gl, renderCalls, currentSize, camera, VideoEncoder, applyFrame } = setup()
    expect(currentSize()).toStrictEqual({ x: 800, y: 600 })

    await encodePreviz({
      graph: singleActorMonologue,
      gl,
      scene: {},
      camera,
      applyFrame,
      env: {
        VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
        VideoFrame: FakeVideoFrame as unknown as typeof globalThis.VideoFrame,
      },
    })

    // Every render call during export happened at the fixed export geometry...
    for (const call of renderCalls) {
      expect(call.width).toBe(EXPORT_WIDTH)
      expect(call.height).toBe(EXPORT_HEIGHT)
    }
    expect(camera.aspect).toBeCloseTo(800 / 600) // restored, not left at 1080/1920
    // ...and the on-screen canvas is restored afterward.
    expect(currentSize()).toStrictEqual({ x: 800, y: 600 })
  })

  it("US-PS-008 · camera.aspect is forced to the export ratio (1080/1920) while frames are being applied", async () => {
    const { gl, camera, VideoEncoder } = setup()
    const seenAspects: number[] = []
    const applyFrame = vi.fn(() => {
      seenAspects.push(camera.aspect as number)
    })

    await encodePreviz({
      graph: singleActorMonologue,
      gl,
      scene: {},
      camera,
      applyFrame,
      env: {
        VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
        VideoFrame: FakeVideoFrame as unknown as typeof globalThis.VideoFrame,
      },
    })

    expect(seenAspects.length).toBeGreaterThan(0)
    for (const aspect of seenAspects) {
      expect(aspect).toBeCloseTo(EXPORT_WIDTH / EXPORT_HEIGHT)
    }
  })

  it("US-PS-008 · progress is reported as f/totalFrames, monotonically, from 0 to 1", async () => {
    const { gl, camera, VideoEncoder, applyFrame } = setup()
    const progressValues: number[] = []

    await encodePreviz({
      graph: singleActorMonologue,
      gl,
      scene: {},
      camera,
      applyFrame,
      onProgress: (p) => progressValues.push(p),
      env: {
        VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
        VideoFrame: FakeVideoFrame as unknown as typeof globalThis.VideoFrame,
      },
    })

    // f/totalFrames for f in [0, totalFrames), then one final call with exactly 1.
    expect(progressValues).toHaveLength(totalFrames + 1)
    expect(progressValues[0]).toBe(0)
    expect(progressValues[progressValues.length - 1]).toBe(1)
    for (let f = 0; f < totalFrames; f++) {
      expect(progressValues[f]).toBe(f / totalFrames)
    }
    for (let i = 1; i < progressValues.length; i++) {
      expect(progressValues[i]).toBeGreaterThanOrEqual(progressValues[i - 1] as number)
    }
  })

  it("US-PS-008 · actor identity sidecar mirrors graph.actors' id/label/colorTag.hex exactly (F-PS-006 mapping preserved)", async () => {
    const { gl, camera, VideoEncoder, applyFrame } = setup()

    const result = await encodePreviz({
      graph: singleActorMonologue,
      gl,
      scene: {},
      camera,
      applyFrame,
      env: {
        VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
        VideoFrame: FakeVideoFrame as unknown as typeof globalThis.VideoFrame,
      },
    })

    expect(result.sidecar.graphId).toBe(singleActorMonologue.id)
    expect(result.sidecar.actors).toStrictEqual(
      singleActorMonologue.actors.map((a) => ({ id: a.id, label: a.label, colorHex: a.colorTag.hex }))
    )
    expect(result.sidecar.totalFrames).toBe(totalFrames)
    expect(result.sidecar.width).toBe(EXPORT_WIDTH)
    expect(result.sidecar.height).toBe(EXPORT_HEIGHT)
    expect(result.sidecar.format).toBe("mp4")
  })

  it("US-PS-008 · export never mutates the graph, even across a full capture pass (F-PS-008: failed export must not corrupt the project)", async () => {
    const before = structuredClone(singleActorMonologue)
    const { gl, camera, VideoEncoder, applyFrame } = setup()

    await encodePreviz({
      graph: singleActorMonologue,
      gl,
      scene: {},
      camera,
      applyFrame,
      env: {
        VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
        VideoFrame: FakeVideoFrame as unknown as typeof globalThis.VideoFrame,
      },
    })

    expect(singleActorMonologue).toStrictEqual(before)
  })
})
