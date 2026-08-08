/**
 * D-02: export resolution (1080x1920) must not depend on the on-screen
 * canvas size. Rather than an offscreen render target (which would need
 * its own duplicate scene-graph attachment and a manual pixel readback
 * path), this temporarily resizes the *live* renderer's drawing buffer via
 * `setSize(width, height, false)` — the `false` ("updateStyle") is load
 * bearing: it resizes only the WebGL drawing buffer, not the canvas's CSS
 * box, so the on-screen element doesn't visibly jump during export. The
 * camera's `aspect` is forced to match so the framing at export resolution
 * is identical to what `resolveCamera`/`evaluate` intended (§4: "캔버스가
 * 그 비율이 아니면 레터박스로 맞춘다 — export와 프리뷰의 구도가 달라지면
 * 안 된다").
 *
 * Both are restored by the returned callback — `encode.ts` calls it from a
 * `finally` block so a mid-export failure or cancellation still leaves the
 * on-screen preview exactly as it was.
 */
import type { CameraLike, RendererLike, SizeVector } from "./types"

/**
 * A minimal `THREE.Vector2`-compatible target: `gl.getSize` (real
 * `WebGLRenderer`) calls `target.set(width, height)`, so the target needs
 * that method, not just `x`/`y` fields — see `SizeVector`'s doc comment.
 */
function createSizeVector(): SizeVector {
  return {
    x: 0,
    y: 0,
    set(x: number, y: number) {
      this.x = x
      this.y = y
      return this
    },
  }
}

export function forceExportResolution(
  gl: RendererLike,
  camera: CameraLike,
  width: number,
  height: number
): () => void {
  const previousSize = gl.getSize(createSizeVector())
  const hadAspect = camera.aspect !== undefined
  const previousAspect = camera.aspect

  gl.setSize(width, height, false)
  if (hadAspect) {
    camera.aspect = width / height
    camera.updateProjectionMatrix?.()
  }

  return function restore() {
    gl.setSize(previousSize.x, previousSize.y, false)
    if (hadAspect) {
      camera.aspect = previousAspect
      camera.updateProjectionMatrix?.()
    }
  }
}
