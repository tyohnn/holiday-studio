/**
 * §6's offline export path, minus the actual MP4 encoding (a later task):
 *
 *   for (let f = 0; f < ceil(totalDurationSec * fps); f++) {
 *     const t = f / fps;
 *     applyFrame(evaluate(graph, t));   // same function, not realtime
 *     renderer.render(scene, camera);   // sync render
 *     encoder.encode(new VideoFrame(canvas, { timestamp: f * 1e6 / fps }));
 *   }
 *
 * `renderFrames` below is that loop with the three.js/WebCodecs lines
 * replaced by a caller-supplied callback, so it's a **pure iterator over
 * `t` values** that can be exercised in tests without a renderer or
 * `VideoEncoder`. "해상도 1080x1920, 24fps, 무음, avc1" (resolution/codec)
 * belong to whatever calls this, not to this stepper.
 */

import type { SceneGraph } from "@previz/scene-graph"
import { evaluate, type EvaluateOptions, type FrameState } from "./evaluate.js"

export function computeTotalFrames(totalDurationSec: number, fps: number): number {
  return Math.ceil(totalDurationSec * fps)
}

export function frameTimeSec(frameIndex: number, fps: number): number {
  return frameIndex / fps
}

/** The pure `t` sequence a capture pass steps through — `f / fps` for `f` in `[0, totalFrames)`. */
export function iterateFrameTimes(totalDurationSec: number, fps: number): number[] {
  const totalFrames = computeTotalFrames(totalDurationSec, fps)
  return Array.from({ length: totalFrames }, (_, f) => frameTimeSec(f, fps))
}

export type RenderFrameCallback = (
  frame: FrameState,
  frameIndex: number,
  totalFrames: number
) => void | Promise<void>

export type RenderFramesOptions = EvaluateOptions & {
  /** Defaults to `graph.meta.fps` (always 24 per the schema, but overridable for tests/tools). */
  fps?: number
}

/**
 * Steps `graph` frame-by-frame at `fps` and calls `onFrame` with each
 * `evaluate()` result — §7: "export는 순수 읽기" (`graph` is only ever
 * read, never written), so a failure partway through can't corrupt the
 * project.
 */
export async function renderFrames(
  graph: SceneGraph,
  onFrame: RenderFrameCallback,
  options: RenderFramesOptions = {}
): Promise<void> {
  const fps = options.fps ?? graph.meta.fps
  const totalFrames = computeTotalFrames(graph.meta.totalDurationSec, fps)
  for (let frameIndex = 0; frameIndex < totalFrames; frameIndex++) {
    const t = frameTimeSec(frameIndex, fps)
    const frame = evaluate(graph, t, { reducedMotion: options.reducedMotion })
    await onFrame(frame, frameIndex, totalFrames)
  }
}
