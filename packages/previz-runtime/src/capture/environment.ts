/**
 * The browser globals `capability.ts`/`encode.ts` need, injectable so both
 * can be exercised in plain Node (no jsdom, no real WebCodecs) with
 * stubbed constructors — see `tests/capture-capability.test.ts` and
 * `tests/capture-encode.test.ts`. `defaultCaptureEnvironment()` reads the
 * real globals at *call time* (not module load time), so this file itself
 * never throws just from being imported in Node.
 */
export type CaptureEnvironment = {
  VideoEncoder?: typeof VideoEncoder
  VideoFrame?: typeof VideoFrame
  MediaRecorder?: typeof MediaRecorder
}

export function defaultCaptureEnvironment(): CaptureEnvironment {
  const scope = globalThis as unknown as Partial<CaptureEnvironment>
  return {
    VideoEncoder: scope.VideoEncoder,
    VideoFrame: scope.VideoFrame,
    MediaRecorder: scope.MediaRecorder,
  }
}
