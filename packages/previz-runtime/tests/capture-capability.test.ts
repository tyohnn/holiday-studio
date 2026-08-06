import { describe, expect, it } from "vitest"
import { detectCapturePath } from "../src/capture/capability"
import { WEBM_MIME } from "../src/capture/constants"
import { createFakeMediaRecorderClass, createFakeVideoEncoderClass } from "./support/capture-doubles"

/**
 * D-02's capability ladder: prefer WebCodecs `avc1`, fall back to
 * `MediaRecorder` webm, report "unsupported" (not a silent failure) when
 * neither works. All exercised with stubbed globals — no real browser.
 */
describe("US-PS-008 · capability detection은 stub된 전역 객체로 올바른 경로를 고른다", () => {
  it("US-PS-008 · VideoEncoder present and avc1 config supported -> mp4", async () => {
    const VideoEncoder = createFakeVideoEncoderClass({ configSupported: true })
    const path = await detectCapturePath({
      VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
    })
    expect(path).toBe("mp4")
  })

  it("US-PS-008 · VideoEncoder present but avc1 config unsupported, MediaRecorder supports webm -> webm", async () => {
    const VideoEncoder = createFakeVideoEncoderClass({ configSupported: false })
    const MediaRecorder = createFakeMediaRecorderClass({ supportedMimeTypes: [WEBM_MIME] })
    const path = await detectCapturePath({
      VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
      MediaRecorder: MediaRecorder as unknown as typeof globalThis.MediaRecorder,
    })
    expect(path).toBe("webm")
  })

  it("US-PS-008 · no VideoEncoder at all, MediaRecorder supports webm -> webm", async () => {
    const MediaRecorder = createFakeMediaRecorderClass({ supportedMimeTypes: [WEBM_MIME] })
    const path = await detectCapturePath({
      MediaRecorder: MediaRecorder as unknown as typeof globalThis.MediaRecorder,
    })
    expect(path).toBe("webm")
  })

  it("US-PS-008 · neither VideoEncoder nor MediaRecorder present -> unsupported", async () => {
    const path = await detectCapturePath({})
    expect(path).toBe("unsupported")
  })

  it("US-PS-008 · VideoEncoder unsupported and MediaRecorder also unsupported -> unsupported", async () => {
    const VideoEncoder = createFakeVideoEncoderClass({ configSupported: false })
    const MediaRecorder = createFakeMediaRecorderClass({ supportedMimeTypes: [] })
    const path = await detectCapturePath({
      VideoEncoder: VideoEncoder as unknown as typeof globalThis.VideoEncoder,
      MediaRecorder: MediaRecorder as unknown as typeof globalThis.MediaRecorder,
    })
    expect(path).toBe("unsupported")
  })

  it("US-PS-008 · a VideoEncoder without isConfigSupported is assumed supported (mp4), rather than wrongly refused", async () => {
    class BareVideoEncoder {
      constructor() {}
    }
    const path = await detectCapturePath({
      VideoEncoder: BareVideoEncoder as unknown as typeof globalThis.VideoEncoder,
    })
    expect(path).toBe("mp4")
  })

  it("US-PS-008 · isConfigSupported rejecting is treated as unsupported, not a thrown error", async () => {
    class ThrowingVideoEncoder {
      static isConfigSupported() {
        return Promise.reject(new Error("boom"))
      }
      constructor() {}
    }
    const MediaRecorder = createFakeMediaRecorderClass({ supportedMimeTypes: [WEBM_MIME] })
    const path = await detectCapturePath({
      VideoEncoder: ThrowingVideoEncoder as unknown as typeof globalThis.VideoEncoder,
      MediaRecorder: MediaRecorder as unknown as typeof globalThis.MediaRecorder,
    })
    expect(path).toBe("webm")
  })
})
