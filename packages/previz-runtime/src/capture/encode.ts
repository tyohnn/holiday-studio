/**
 * D-02's offline capture loop (`docs/architecture/03-runtime.md` §6),
 * wired to a real encoder: steps `t = f / fps` via `iterateFrameTimes`
 * (`../export.ts`, already rAF-independent by construction), applies each
 * frame, renders synchronously, and feeds the result to `VideoEncoder` +
 * `mp4-muxer`, or to `MediaRecorder` when WebCodecs isn't available.
 *
 * This never records real-time playback — every frame is produced by a
 * synchronous `applyFrame` + `gl.render()` pair inside this loop, so a slow
 * machine yields a slower export, never a dropped frame baked into the
 * file (the one exception is the `MediaRecorder` fallback's *timestamps*,
 * which are wall-clock; see `runMediaRecorderCapture`'s comment).
 */
import type { SceneGraph } from "@previz/scene-graph"
import { ArrayBufferTarget, Muxer } from "mp4-muxer"
import { evaluate } from "../evaluate"
import { computeTotalFrames, iterateFrameTimes } from "../export"
import { detectCapturePath, type CaptureFormat } from "./capability"
import {
  AVC1_CODEC,
  EXPORT_HEIGHT,
  EXPORT_WIDTH,
  KEYFRAME_INTERVAL_FRAMES,
  VIDEO_BITRATE_BPS,
  WEBM_MIME,
} from "./constants"
import { defaultCaptureEnvironment, type CaptureEnvironment } from "./environment"
import { PrevizExportError } from "./errors"
import { forceExportResolution } from "./resolution"
import { buildActorIdentitySidecar, type ExportSidecar } from "./sidecar"
import type { ApplyFrame, CameraLike, RendererLike } from "./types"

export type EncodePrevizOptions = {
  /** Read-only for the duration of the export — never mutated (F-PS-008: a failed export must not corrupt the project). */
  graph: SceneGraph
  gl: RendererLike
  /** Passed straight through to `gl.render(scene, camera)`; opaque to this module. */
  scene: unknown
  camera: CameraLike
  applyFrame: ApplyFrame
  /** Called with `f / totalFrames` for every frame, then once more with exactly `1` after the last frame. */
  onProgress?: (progress: number) => void
  signal?: AbortSignal
  reducedMotion?: boolean
  /** Defaults to D-02's fixed 1080. */
  width?: number
  /** Defaults to D-02's fixed 1920. */
  height?: number
  /** Defaults to `graph.meta.fps` (schema literal `24`). */
  fps?: number
  /** Injectable for tests; defaults to real browser globals. */
  env?: CaptureEnvironment
}

export type EncodePrevizResult = {
  format: CaptureFormat
  blob: Blob
  sidecar: ExportSidecar
}

export async function encodePreviz(options: EncodePrevizOptions): Promise<EncodePrevizResult> {
  const {
    graph,
    gl,
    scene,
    camera,
    applyFrame,
    onProgress,
    signal,
    reducedMotion = false,
    width = EXPORT_WIDTH,
    height = EXPORT_HEIGHT,
    fps = graph.meta.fps,
    env = defaultCaptureEnvironment(),
  } = options

  throwIfAborted(signal)

  const capturePath = await detectCapturePath(env)
  if (capturePath === "unsupported") {
    throw new PrevizExportError(
      "unsupported",
      "Neither WebCodecs (VideoEncoder + avc1) nor MediaRecorder is available in this browser; guide-video export cannot run here."
    )
  }

  const times = iterateFrameTimes(graph.meta.totalDurationSec, fps)
  const totalFrames = computeTotalFrames(graph.meta.totalDurationSec, fps)

  const ctx: CaptureLoopContext = {
    graph,
    gl,
    scene,
    camera,
    applyFrame,
    onProgress,
    signal,
    reducedMotion,
    fps,
    width,
    height,
    times,
    totalFrames,
    env,
  }

  // D-02 / §4: export must compose identically to preview, so the
  // renderer's drawing buffer and the camera's aspect are forced to the
  // fixed export geometry for the whole capture pass, and always restored
  // — including when a frame throws or the signal is aborted mid-loop.
  const restore = forceExportResolution(gl, camera, width, height)
  try {
    return capturePath === "mp4" ? await runWebCodecsCapture(ctx) : await runMediaRecorderCapture(ctx)
  } finally {
    restore()
  }
}

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) {
    throw new PrevizExportError("cancelled", "Export was cancelled before it started.")
  }
}

type CaptureLoopContext = {
  graph: SceneGraph
  gl: RendererLike
  scene: unknown
  camera: CameraLike
  applyFrame: ApplyFrame
  onProgress?: (progress: number) => void
  signal?: AbortSignal
  reducedMotion: boolean
  fps: number
  width: number
  height: number
  times: number[]
  totalFrames: number
  env: CaptureEnvironment
}

async function runWebCodecsCapture(ctx: CaptureLoopContext): Promise<EncodePrevizResult> {
  const VideoEncoderCtor = ctx.env.VideoEncoder
  const VideoFrameCtor = ctx.env.VideoFrame
  if (!VideoEncoderCtor || !VideoFrameCtor) {
    // detectCapturePath said "mp4" is available, so this would only happen
    // if `env` was hand-constructed inconsistently by a caller/test.
    throw new PrevizExportError("unsupported", "VideoEncoder/VideoFrame constructors are unavailable.")
  }

  const target = new ArrayBufferTarget()
  const muxer = new Muxer({
    target,
    video: { codec: "avc", width: ctx.width, height: ctx.height, frameRate: ctx.fps },
    fastStart: "in-memory",
  })

  let encoderError: unknown

  const encoder = new VideoEncoderCtor({
    output: (chunk, meta) => {
      const data = new Uint8Array(chunk.byteLength)
      chunk.copyTo(data)
      muxer.addVideoChunkRaw(data, chunk.type, chunk.timestamp, chunk.duration ?? 0, meta)
    },
    error: (error) => {
      encoderError = error
    },
  })

  encoder.configure({
    codec: AVC1_CODEC,
    width: ctx.width,
    height: ctx.height,
    framerate: ctx.fps,
    bitrate: VIDEO_BITRATE_BPS,
  })

  try {
    for (let f = 0; f < ctx.times.length; f++) {
      if (ctx.signal?.aborted) {
        throw new PrevizExportError("cancelled", "Export was cancelled.")
      }
      ctx.onProgress?.(f / ctx.totalFrames)

      const t = ctx.times[f]
      if (t === undefined) continue // unreachable: f < ctx.times.length

      const frame = evaluate(ctx.graph, t, { reducedMotion: ctx.reducedMotion })
      await ctx.applyFrame(frame, t)
      ctx.gl.render(ctx.scene, ctx.camera)

      const source = ctx.gl.domElement as unknown as CanvasImageSource
      const videoFrame = new VideoFrameCtor(source, {
        timestamp: Math.round((f * 1_000_000) / ctx.fps),
      })
      encoder.encode(videoFrame, { keyFrame: f % KEYFRAME_INTERVAL_FRAMES === 0 })
      videoFrame.close()

      if (encoderError !== undefined) {
        throw new PrevizExportError("encode-error", "VideoEncoder reported an error during export.", {
          cause: encoderError,
        })
      }
    }
  } catch (error) {
    encoder.close()
    throw error
  }

  await encoder.flush()
  encoder.close()
  muxer.finalize()

  ctx.onProgress?.(1)

  const blob = new Blob([target.buffer], { type: "video/mp4" })
  const sidecar = buildActorIdentitySidecar(ctx.graph, {
    fps: ctx.fps,
    width: ctx.width,
    height: ctx.height,
    format: "mp4",
    codec: AVC1_CODEC,
  })

  return { format: "mp4", blob, sidecar }
}

/**
 * D-02's documented fallback: "MediaRecorder(webm) 실시간 캡처로 낮추고 UI에
 * 포맷을 표기한다" — this path is explicitly accepted as a lower-fidelity,
 * real-time capture, unlike the primary WebCodecs path. It still drives
 * frames from the same deterministic `f/fps` loop (never free-running
 * `requestAnimationFrame` playback): the canvas's `captureStream(0)` puts
 * the track in manual mode, and `track.requestFrame()` is called once per
 * stepped frame, so the *sequence and content* of frames is exactly the
 * deterministic schedule — only the muxed timestamps inside the resulting
 * webm are wall-clock-ish, which is the accepted cost of this fallback.
 */
async function runMediaRecorderCapture(ctx: CaptureLoopContext): Promise<EncodePrevizResult> {
  const MediaRecorderCtor = ctx.env.MediaRecorder
  if (!MediaRecorderCtor) {
    throw new PrevizExportError("unsupported", "MediaRecorder is unavailable in this environment.")
  }

  const captureStream = ctx.gl.domElement.captureStream
  if (!captureStream) {
    throw new PrevizExportError(
      "unsupported",
      "Canvas.captureStream is unavailable; cannot fall back to MediaRecorder capture."
    )
  }

  const stream = captureStream.call(ctx.gl.domElement, 0)
  const [track] = stream.getVideoTracks()
  const capturable = track as (MediaStreamTrack & { requestFrame?: () => void }) | undefined

  const chunks: Blob[] = []
  const recorder = new MediaRecorderCtor(stream, { mimeType: WEBM_MIME })
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data)
  }

  let recordingError: unknown
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve()
    recorder.onerror = (event) => {
      recordingError = event
      resolve()
    }
  })

  recorder.start()

  try {
    for (let f = 0; f < ctx.times.length; f++) {
      if (ctx.signal?.aborted) {
        throw new PrevizExportError("cancelled", "Export was cancelled.")
      }
      ctx.onProgress?.(f / ctx.totalFrames)

      const t = ctx.times[f]
      if (t === undefined) continue // unreachable: f < ctx.times.length

      const frame = evaluate(ctx.graph, t, { reducedMotion: ctx.reducedMotion })
      await ctx.applyFrame(frame, t)
      ctx.gl.render(ctx.scene, ctx.camera)
      capturable?.requestFrame?.()
    }
  } catch (error) {
    recorder.stop()
    throw error
  }

  recorder.stop()
  await stopped

  if (recordingError !== undefined) {
    throw new PrevizExportError("encode-error", "MediaRecorder reported an error during export.", {
      cause: recordingError,
    })
  }

  ctx.onProgress?.(1)

  const blob = new Blob(chunks, { type: "video/webm" })
  const sidecar = buildActorIdentitySidecar(ctx.graph, {
    fps: ctx.fps,
    width: ctx.width,
    height: ctx.height,
    format: "webm",
    codec: "vp9",
  })

  return { format: "webm", blob, sidecar }
}
