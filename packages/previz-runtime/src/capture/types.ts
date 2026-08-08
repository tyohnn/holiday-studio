/**
 * The structural (duck-typed) surfaces `encode.ts` needs from a live
 * three.js renderer/camera. These are deliberately narrower than
 * `THREE.WebGLRenderer`/`THREE.Camera` for two reasons:
 *
 *  1. This module must stay testable headlessly (no GPU, no real three.js
 *     objects) — see `tests/capture-encode.test.ts`'s fakes.
 *  2. Method-shorthand signatures (`render(scene: unknown, camera:
 *     unknown): void`, not `render: (scene: unknown, camera: unknown) =>
 *     void`) opt into TypeScript's bivariant method-parameter checking, so
 *     a real `THREE.WebGLRenderer` (whose `render` takes `Object3D`/
 *     `Camera`, not `unknown`) still satisfies this type structurally.
 */

import type { FrameState } from "../evaluate"

/**
 * Mirrors `THREE.Vector2`'s shape, which is what `WebGLRenderer.getSize`
 * writes into. Real `WebGLRenderer.getSize(target)` is implemented as
 * `return target.set(_width, _height)` (three.js's `WebGLRenderer.js`) —
 * it never assigns `target.x`/`target.y` directly — so `set` is a required
 * part of this contract, not just the two fields. A plain `{ x: 0, y: 0 }`
 * satisfies the `{x, y}` shape but throws `target.set is not a function`
 * against the real renderer.
 */
export type SizeVector = {
  x: number
  y: number
  set(x: number, y: number): SizeVector
}

/** The subset of `HTMLCanvasElement` the `MediaRecorder` fallback path needs. */
export type CaptureCanvas = {
  captureStream?(frameRequestRate?: number): MediaStream
}

/** The subset of `THREE.WebGLRenderer` the capture loop needs. */
export type RendererLike = {
  domElement: CaptureCanvas
  render(scene: unknown, camera: unknown): void
  setSize(width: number, height: number, updateStyle?: boolean): void
  getSize(target: SizeVector): SizeVector
}

/** The subset of `THREE.PerspectiveCamera` the capture loop needs (to force the 9:16 export aspect). */
export type CameraLike = {
  aspect?: number
  updateProjectionMatrix?(): void
}

/**
 * Applies one `evaluate()` result to the live `scene`/`camera` before
 * `gl.render()` is called for that frame. The capture loop in this module
 * doesn't know how to mutate three.js objects itself (that's the R3F
 * apply-only layer's job per `docs/architecture/03-runtime.md` §5/§6) — the
 * caller supplies this, typically by re-rendering `<PrevizCanvas t={t}
 * onReady={...} />` synchronously (e.g. via `flushSync`) so its
 * `useLayoutEffect`s apply the frame before this function returns.
 */
export type ApplyFrame = (frame: FrameState, t: number) => void | Promise<void>
