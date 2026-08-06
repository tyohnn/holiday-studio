import { describe, expect, it, vi } from "vitest"
import { singleActorMonologue } from "@previz/scene-graph/fixtures"
import { encodePreviz } from "../src/capture/encode"
import { PrevizExportError } from "../src/capture/errors"
import {
  createFakeCamera,
  createFakeRenderer,
  createFakeVideoEncoderClass,
  FakeVideoFrame,
} from "./support/capture-doubles"

describe("US-PS-008 · encodePreviz — 실패는 타입이 있는 에러이지 문자열 throw가 아니다", () => {
  it("US-PS-008 · neither VideoEncoder nor MediaRecorder available -> PrevizExportError with reason 'unsupported'", async () => {
    const { gl } = createFakeRenderer()
    const camera = createFakeCamera()

    const error = await encodePreviz({
      graph: singleActorMonologue,
      gl,
      scene: {},
      camera,
      applyFrame: vi.fn(),
      env: {},
    }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(PrevizExportError)
    expect((error as PrevizExportError).reason).toBe("unsupported")
    expect(typeof (error as PrevizExportError).message).toBe("string")
  })

  it("US-PS-008 · a VideoEncoder error callback surfaces as a typed 'encode-error', not a crash mid-loop with no signal", async () => {
    const { gl } = createFakeRenderer()
    const camera = createFakeCamera()
    const VideoEncoder = createFakeVideoEncoderClass({ configSupported: true, failOnFrameIndex: 0 })

    const error = await encodePreviz({
      graph: singleActorMonologue,
      gl,
      scene: {},
      camera,
      applyFrame: vi.fn(),
      env: {
        VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
        VideoFrame: FakeVideoFrame as unknown as typeof globalThis.VideoFrame,
      },
    }).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(PrevizExportError)
    expect((error as PrevizExportError).reason).toBe("encode-error")
  })

  it("US-PS-008 · a failed export leaves the graph untouched (F-PS-008: 실패 후 프로젝트 손상 없이 재시도)", async () => {
    const before = structuredClone(singleActorMonologue)
    const { gl } = createFakeRenderer()
    const camera = createFakeCamera()
    const VideoEncoder = createFakeVideoEncoderClass({ configSupported: true, failOnFrameIndex: 0 })

    await encodePreviz({
      graph: singleActorMonologue,
      gl,
      scene: {},
      camera,
      applyFrame: vi.fn(),
      env: {
        VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
        VideoFrame: FakeVideoFrame as unknown as typeof globalThis.VideoFrame,
      },
    }).catch(() => undefined)

    expect(singleActorMonologue).toStrictEqual(before)
  })

  it("US-PS-008 · after a failed export, a retry with a working encoder still succeeds (no lingering state corrupts the retry)", async () => {
    const { gl: gl1 } = createFakeRenderer()
    const camera1 = createFakeCamera()
    const failingEncoder = createFakeVideoEncoderClass({ configSupported: true, failOnFrameIndex: 0 })

    await encodePreviz({
      graph: singleActorMonologue,
      gl: gl1,
      scene: {},
      camera: camera1,
      applyFrame: vi.fn(),
      env: {
        VideoEncoder: failingEncoder as unknown as typeof globalThis.VideoEncoder,
        VideoFrame: FakeVideoFrame as unknown as typeof globalThis.VideoFrame,
      },
    }).catch(() => undefined)

    const { gl: gl2 } = createFakeRenderer()
    const camera2 = createFakeCamera()
    const workingEncoder = createFakeVideoEncoderClass({ configSupported: true })

    const result = await encodePreviz({
      graph: singleActorMonologue,
      gl: gl2,
      scene: {},
      camera: camera2,
      applyFrame: vi.fn(),
      env: {
        VideoEncoder: workingEncoder as unknown as typeof globalThis.VideoEncoder,
        VideoFrame: FakeVideoFrame as unknown as typeof globalThis.VideoFrame,
      },
    })

    expect(result.format).toBe("mp4")
    expect(result.blob.size).toBeGreaterThan(0)
  })
})
