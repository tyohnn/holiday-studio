/**
 * F-PS-006 requires export to use the same actor id/color/label mapping as
 * the preview; F-PS-008 wants that mapping preserved for downstream
 * generative use. The MP4 container itself carries no such structured
 * metadata track worth relying on cross-tool, so this is returned
 * alongside the video as a plain JS object the caller can serialize
 * (e.g. to JSON) however it likes — never smuggled into the container.
 */
import type { SceneGraph } from "@previz/scene-graph"
import { computeTotalFrames } from "../export"
import type { CaptureFormat } from "./capability"

export type ActorIdentity = {
  id: string
  label: string
  colorHex: string
}

export type ExportSidecar = {
  graphId: string
  fps: number
  width: number
  height: number
  totalFrames: number
  durationSec: number
  format: CaptureFormat
  codec: string
  actors: ActorIdentity[]
}

export function buildActorIdentitySidecar(
  graph: SceneGraph,
  params: { fps: number; width: number; height: number; format: CaptureFormat; codec: string }
): ExportSidecar {
  return {
    graphId: graph.id,
    fps: params.fps,
    width: params.width,
    height: params.height,
    totalFrames: computeTotalFrames(graph.meta.totalDurationSec, params.fps),
    durationSec: graph.meta.totalDurationSec,
    format: params.format,
    codec: params.codec,
    actors: graph.actors.map((actor) => ({
      id: actor.id,
      label: actor.label,
      colorHex: actor.colorTag.hex,
    })),
  }
}
