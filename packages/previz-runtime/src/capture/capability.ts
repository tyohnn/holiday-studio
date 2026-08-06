/**
 * D-02's capability ladder: prefer client-side WebCodecs (`avc1` MP4);
 * fall back to `MediaRecorder` (webm) when WebCodecs isn't available or
 * can't produce our fixed 1080x1920/24fps `avc1` config; report
 * "unsupported" (never a silent no-op) when neither works, so the caller
 * can surface Safari-style guidance ("try Chrome") per D-02.
 */
import { AVC1_CODEC, EXPORT_HEIGHT, EXPORT_WIDTH, WEBM_MIME } from "./constants"
import { defaultCaptureEnvironment, type CaptureEnvironment } from "./environment"

export type CaptureFormat = "mp4" | "webm"

export async function detectCapturePath(
  env: CaptureEnvironment = defaultCaptureEnvironment()
): Promise<CaptureFormat | "unsupported"> {
  if (env.VideoEncoder && (await supportsAvc1(env.VideoEncoder))) {
    return "mp4"
  }
  if (env.MediaRecorder && supportsWebm(env.MediaRecorder)) {
    return "webm"
  }
  return "unsupported"
}

async function supportsAvc1(VideoEncoderCtor: typeof VideoEncoder): Promise<boolean> {
  if (typeof VideoEncoderCtor.isConfigSupported !== "function") {
    // The constructor exists but can't self-report support; assume yes and
    // let `configure()` surface a real failure later as an `encode-error`
    // rather than wrongly refusing an environment that would've worked.
    return true
  }
  try {
    const result = await VideoEncoderCtor.isConfigSupported({
      codec: AVC1_CODEC,
      width: EXPORT_WIDTH,
      height: EXPORT_HEIGHT,
    })
    return result.supported === true
  } catch {
    return false
  }
}

function supportsWebm(MediaRecorderCtor: typeof MediaRecorder): boolean {
  if (typeof MediaRecorderCtor.isTypeSupported !== "function") {
    return true
  }
  try {
    return MediaRecorderCtor.isTypeSupported(WEBM_MIME)
  } catch {
    return false
  }
}
