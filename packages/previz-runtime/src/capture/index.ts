/**
 * Browser-only guide-video export (F-PS-008 / D-02). Deliberately **not**
 * re-exported from `../index.ts` — that barrel is the pure layer
 * (`evaluate`/`rig`/`actions`/`camera`/`shot-lookup`/`export`) and must
 * stay free of DOM/WebCodecs so its tests keep running in plain Node
 * (`docs/architecture/03-runtime.md` §5). Import this from
 * `@previz/previz-runtime/capture`.
 */
export { encodePreviz } from "./encode"
export type { EncodePrevizOptions, EncodePrevizResult } from "./encode"

export { detectCapturePath } from "./capability"
export type { CaptureFormat } from "./capability"

export { PrevizExportError } from "./errors"
export type { ExportFailureReason } from "./errors"

export { defaultCaptureEnvironment } from "./environment"
export type { CaptureEnvironment } from "./environment"

export { buildActorIdentitySidecar } from "./sidecar"
export type { ActorIdentity, ExportSidecar } from "./sidecar"

export { forceExportResolution } from "./resolution"

export type { ApplyFrame, CameraLike, CaptureCanvas, RendererLike, SizeVector } from "./types"

export {
  AVC1_CODEC,
  EXPORT_FPS_DEFAULT,
  EXPORT_HEIGHT,
  EXPORT_WIDTH,
  KEYFRAME_INTERVAL_FRAMES,
  VIDEO_BITRATE_BPS,
  WEBM_MIME,
} from "./constants"
