/**
 * Headless doubles for `src/capture/*`'s tests. `packages/previz-runtime`'s
 * vitest environment is plain Node (`vitest.config.ts`: `environment:
 * "node"`) — there is no jsdom, no real WebGL context, no real
 * `VideoEncoder`. Everything here is a duck-typed fake that satisfies just
 * the structural surfaces `src/capture/types.ts` declares, plus fakes for
 * the injectable `CaptureEnvironment` constructors, so the *real*
 * `encodePreviz` code path (including the real `mp4-muxer` `Muxer`) runs
 * end to end in these tests — only the browser boundary is faked.
 *
 * Not a `*.test.ts` file itself, so vitest's `tests/**\/*.test.ts` include
 * pattern (`vitest.config.ts`) never picks it up as a suite.
 */
import { vi } from "vitest"
import type { CaptureEnvironment } from "../../src/capture/environment"
import type { CameraLike, RendererLike } from "../../src/capture/types"

// ---------------------------------------------------------------------------
// Renderer / camera
// ---------------------------------------------------------------------------

export type FakeRenderCall = { scene: unknown; camera: unknown; width: number; height: number }

export type FakeCaptureCanvas = {
  captureStream?: (frameRequestRate?: number) => MediaStream
}

export function createFakeRenderer(initial: { width: number; height: number } = { width: 800, height: 600 }) {
  let size = { x: initial.width, y: initial.height }
  const renderCalls: FakeRenderCall[] = []
  const domElement: FakeCaptureCanvas = {}

  const gl: RendererLike = {
    domElement,
    render(scene, camera) {
      renderCalls.push({ scene, camera, width: size.x, height: size.y })
    },
    setSize(width, height) {
      size = { x: width, y: height }
    },
    getSize(target) {
      // Real `WebGLRenderer.getSize` is `return target.set(_width,
      // _height)` — never a direct `target.x =`/`target.y =` assignment —
      // so this fake must call `.set` too, or it would silently accept a
      // plain `{x, y}` object the real renderer rejects with
      // `target.set is not a function` (see `capture/resolution.ts`).
      return target.set(size.x, size.y)
    },
  }

  return {
    gl,
    domElement,
    renderCalls,
    currentSize: () => ({ ...size }),
  }
}

export function createFakeCamera(initialAspect = 800 / 600): CameraLike & { updateProjectionMatrix: () => void } {
  return {
    aspect: initialAspect,
    updateProjectionMatrix: vi.fn(),
  }
}

// ---------------------------------------------------------------------------
// WebCodecs doubles
// ---------------------------------------------------------------------------

export class FakeVideoFrame {
  readonly timestamp: number
  closed = false

  constructor(_source: unknown, init: { timestamp?: number } = {}) {
    this.timestamp = init.timestamp ?? 0
  }

  close(): void {
    this.closed = true
  }
}

export class FakeEncodedVideoChunk {
  readonly type: "key" | "delta"
  readonly timestamp: number
  readonly duration: number | null
  readonly byteLength: number
  private readonly bytes: Uint8Array

  constructor(type: "key" | "delta", timestamp: number, duration: number, byteLength = 16) {
    this.type = type
    this.timestamp = timestamp
    this.duration = duration
    this.byteLength = byteLength
    this.bytes = new Uint8Array(byteLength)
    for (let i = 0; i < byteLength; i++) {
      this.bytes[i] = (timestamp + i) % 256
    }
  }

  copyTo(destination: Uint8Array): void {
    destination.set(this.bytes)
  }
}

export type FakeVideoEncoderOptions = {
  /** What `isConfigSupported` reports; defaults to `true`. */
  configSupported?: boolean
  /** If set, `encode()` calls this frame index will invoke the `error` callback instead of producing a chunk. */
  failOnFrameIndex?: number
}

export function createFakeVideoEncoderClass(options: FakeVideoEncoderOptions = {}) {
  const configSupported = options.configSupported ?? true

  class FakeVideoEncoder {
    static isConfigSupportedCalls: unknown[] = []

    static async isConfigSupported(config: unknown) {
      FakeVideoEncoder.isConfigSupportedCalls.push(config)
      return { supported: configSupported, config }
    }

    encodeCalls = 0
    configureCalls: unknown[] = []
    closed = false
    flushed = false
    // Not `private`: this class is returned from an exported function, and
    // an anonymous class's private members leaking into an exported type's
    // shape is a declaration-emit error (TS4094) under this package's
    // `declaration: true` base tsconfig, even with `noEmit` set locally.
    decoderConfigSent = false
    readonly output: (chunk: FakeEncodedVideoChunk, meta?: unknown) => void
    readonly onError: (error: unknown) => void

    constructor(init: { output: (chunk: FakeEncodedVideoChunk, meta?: unknown) => void; error: (e: unknown) => void }) {
      this.output = init.output
      this.onError = init.error
    }

    configure(config: unknown): void {
      this.configureCalls.push(config)
    }

    encode(frame: FakeVideoFrame, encodeOptions?: { keyFrame?: boolean }): void {
      const frameIndex = this.encodeCalls
      this.encodeCalls++
      if (options.failOnFrameIndex !== undefined && frameIndex === options.failOnFrameIndex) {
        this.onError(new Error(`fake encoder failure at frame ${frameIndex}`))
        return
      }
      const chunk = new FakeEncodedVideoChunk(
        encodeOptions?.keyFrame ? "key" : "delta",
        frame.timestamp,
        Math.round(1_000_000 / 24)
      )
      // Real `VideoEncoder`s report `metadata.decoderConfig` on (at least)
      // the first output chunk — `mp4-muxer`'s `Muxer.finalize()` needs it
      // (codec description bytes) to build the track's `stsd`/`avcC` box.
      // Without this, `finalize()` throws reading `decoderConfig` off a
      // still-`null` track info, which would be a false failure in these
      // fakes, not a real bug in `encode.ts`.
      const meta = this.decoderConfigSent
        ? undefined
        : { decoderConfig: { codec: "avc1.640028", description: new Uint8Array([0, 0, 0, 1]) } }
      this.decoderConfigSent = true
      this.output(chunk, meta)
    }

    async flush(): Promise<void> {
      this.flushed = true
    }

    close(): void {
      this.closed = true
    }
  }

  return FakeVideoEncoder
}

// ---------------------------------------------------------------------------
// MediaRecorder doubles
// ---------------------------------------------------------------------------

export function createFakeCaptureTrack() {
  return { requestFrame: vi.fn() }
}

export function attachFakeCaptureStream(
  domElement: FakeCaptureCanvas,
  track: ReturnType<typeof createFakeCaptureTrack>
): void {
  domElement.captureStream = () =>
    ({
      getVideoTracks: () => [track as unknown as MediaStreamTrack],
    }) as unknown as MediaStream
}

export type FakeMediaRecorderOptions = {
  supportedMimeTypes?: string[]
  isTypeSupported?: boolean
}

export function createFakeMediaRecorderClass(options: FakeMediaRecorderOptions = {}) {
  const hasExplicitList = options.supportedMimeTypes !== undefined
  const supported = new Set(options.supportedMimeTypes ?? [])
  const typeSupportedResult = options.isTypeSupported ?? true

  class FakeMediaRecorder {
    static isTypeSupported(type: string): boolean {
      return hasExplicitList ? supported.has(type) : typeSupportedResult
    }

    ondataavailable: ((event: { data: Blob }) => void) | null = null
    onstop: (() => void) | null = null
    onerror: ((event: unknown) => void) | null = null
    startCalls = 0
    stopCalls = 0

    constructor(
      public readonly stream: MediaStream,
      public readonly options?: { mimeType?: string }
    ) {}

    start(): void {
      this.startCalls++
    }

    stop(): void {
      this.stopCalls++
      queueMicrotask(() => {
        this.ondataavailable?.({ data: new Blob(["fake-webm-bytes"]) })
        this.onstop?.()
      })
    }
  }

  return FakeMediaRecorder
}

// ---------------------------------------------------------------------------
// Environment assembly
// ---------------------------------------------------------------------------

export function buildEnv(overrides: Partial<CaptureEnvironment>): CaptureEnvironment {
  return { ...overrides }
}
