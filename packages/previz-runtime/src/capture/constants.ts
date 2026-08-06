/**
 * D-02 (`docs/architecture/00-decisions.md`) pins the guide-video export
 * format: 1080x1920, 24fps, silent, `avc1`. These constants are the single
 * place that pins those numbers — `encode.ts` and `capability.ts` both read
 * from here rather than repeating literals.
 */

/** Export resolution is fixed regardless of the on-screen canvas (D-02). */
export const EXPORT_WIDTH = 1080
export const EXPORT_HEIGHT = 1920

/**
 * `graph.meta.fps` is a schema literal (always `24`,
 * `packages/scene-graph/src/schema.ts`), so this is only a fallback for
 * callers that construct a `fps` value outside a validated `SceneGraph`.
 */
export const EXPORT_FPS_DEFAULT = 24

/**
 * H.264 High profile, level 4.0. Level 4.0's budget is 8192 macroblocks per
 * frame, and our export is 1080x1920 = 8160 macroblocks (same pixel count
 * as 1920x1080, just rotated for 9:16) at 24fps, comfortably inside that
 * budget — so this level is the right (not over-provisioned) choice for
 * D-02's fixed export geometry.
 */
export const AVC1_CODEC = "avc1.640028"

/** `MediaRecorder` fallback format (D-02): webm, VP9. */
export const WEBM_MIME = "video/webm;codecs=vp9"

/** One keyframe roughly every 2s at 24fps — arbitrary but reasonable for a <=15s clip. */
export const KEYFRAME_INTERVAL_FRAMES = 48

export const VIDEO_BITRATE_BPS = 8_000_000
