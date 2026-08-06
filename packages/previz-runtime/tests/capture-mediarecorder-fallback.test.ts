import { describe, expect, it, vi } from "vitest"
import { singleActorMonologue } from "@previz/scene-graph/fixtures"
import { computeTotalFrames } from "../src/export"
import { encodePreviz } from "../src/capture/encode"
import { WEBM_MIME } from "../src/capture/constants"
import {
  attachFakeCaptureStream,
  createFakeCamera,
  createFakeCaptureTrack,
  createFakeMediaRecorderClass,
  createFakeRenderer,
} from "./support/capture-doubles"

/**
 * D-02's documented fallback: no `VideoEncoder` (or no `avc1` support) ->
 * `MediaRecorder` webm, with the actual produced format surfaced back to
 * the caller so the UI can tell the user. Driven headlessly with a fake
 * `MediaRecorder` + a fake `canvas.captureStream()`/track — no real
 * browser, no real WebCodecs.
 */
describe("US-PS-008 · encodePreviz — VideoEncoder 미지원 시 MediaRecorder(webm)로 낮아지고 포맷을 보고한다", () => {
  const totalFrames = computeTotalFrames(singleActorMonologue.meta.totalDurationSec, singleActorMonologue.meta.fps)

  function setup() {
    const { gl, renderCalls, domElement } = createFakeRenderer({ width: 800, height: 600 })
    const track = createFakeCaptureTrack()
    attachFakeCaptureStream(domElement, track)
    const camera = createFakeCamera(800 / 600)
    const MediaRecorder = createFakeMediaRecorderClass({ supportedMimeTypes: [WEBM_MIME] })
    return { gl, renderCalls, camera, MediaRecorder, track }
  }

  it("US-PS-008 · with no VideoEncoder at all, export succeeds via MediaRecorder and reports format 'webm'", async () => {
    const { gl, camera, MediaRecorder } = setup()

    const result = await encodePreviz({
      graph: singleActorMonologue,
      gl,
      scene: {},
      camera,
      applyFrame: vi.fn(),
      env: {
        MediaRecorder: MediaRecorder as unknown as typeof globalThis.MediaRecorder,
      },
    })

    expect(result.format).toBe("webm")
    expect(result.blob).toBeInstanceOf(Blob)
    expect(result.blob.size).toBeGreaterThan(0)
    expect(result.sidecar.format).toBe("webm")
    expect(result.sidecar.codec).toBe("vp9")
  })

  it("US-PS-008 · the fallback still drives frames deterministically: renders totalFrames times and requests one canvas frame per step", async () => {
    const { gl, renderCalls, camera, MediaRecorder, track } = setup()
    const applyFrame = vi.fn()

    await encodePreviz({
      graph: singleActorMonologue,
      gl,
      scene: {},
      camera,
      applyFrame,
      env: {
        MediaRecorder: MediaRecorder as unknown as typeof globalThis.MediaRecorder,
      },
    })

    expect(renderCalls).toHaveLength(totalFrames)
    expect(applyFrame).toHaveBeenCalledTimes(totalFrames)
    expect(track.requestFrame).toHaveBeenCalledTimes(totalFrames)
  })

  it("US-PS-008 · fallback resolution is also forced to 1080x1920 and restored afterward", async () => {
    const { gl, renderCalls, camera, MediaRecorder } = setup()

    await encodePreviz({
      graph: singleActorMonologue,
      gl,
      scene: {},
      camera,
      applyFrame: vi.fn(),
      env: {
        MediaRecorder: MediaRecorder as unknown as typeof globalThis.MediaRecorder,
      },
    })

    for (const call of renderCalls) {
      expect(call.width).toBe(1080)
      expect(call.height).toBe(1920)
    }
    expect(camera.aspect).toBeCloseTo(800 / 600)
  })

  it("US-PS-008 · fallback progress also runs 0 -> 1 with the totalFrames denominator", async () => {
    const { gl, camera, MediaRecorder } = setup()
    const progressValues: number[] = []

    await encodePreviz({
      graph: singleActorMonologue,
      gl,
      scene: {},
      camera,
      applyFrame: vi.fn(),
      onProgress: (p) => progressValues.push(p),
      env: {
        MediaRecorder: MediaRecorder as unknown as typeof globalThis.MediaRecorder,
      },
    })

    expect(progressValues[0]).toBe(0)
    expect(progressValues[progressValues.length - 1]).toBe(1)
    expect(progressValues).toHaveLength(totalFrames + 1)
  })
})
