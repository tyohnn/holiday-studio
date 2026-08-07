/**
 * The R3F root. §4: "프레임은 9:16 고정. 캔버스가 그 비율이 아니면
 * 레터박스로 맞춘다 — export와 프리뷰의 구도가 달라지면 안 된다." — the
 * inner `<Canvas>` is always constrained to a 9:16 box (via CSS
 * `aspect-ratio`), letterboxed with black bars by the outer container, so
 * whatever renders here composes identically to what `renderFrames`
 * (`export.ts`) would step through offline.
 *
 * This component (and its children) only *apply* `evaluate()`'s result to
 * three.js objects — `t` is a prop, driven externally (by
 * `usePlaybackClock` for live preview, or by `iterateFrameTimes` for
 * export), never derived internally from `useFrame`'s `delta`.
 */

import { useLayoutEffect, useMemo, type CSSProperties } from "react"
import { Canvas, useThree } from "@react-three/fiber"
import * as THREE from "three"
import type { SceneGraph } from "@previz/scene-graph"
import { evaluate } from "../evaluate"
import type { CameraFrame } from "../camera"
import { ActorRig } from "./ActorRig"
import { PropMesh } from "./PropMesh"

const ASPECT_W = 9
const ASPECT_H = 16

function CameraRig({ camera: cameraFrame }: { camera: CameraFrame }) {
  const { camera } = useThree()

  useLayoutEffect(() => {
    camera.position.set(...cameraFrame.position)
    camera.lookAt(...cameraFrame.lookAt)
    // three's base `Camera` has no `fov` — only `PerspectiveCamera` does,
    // which is the only kind this runtime ever asks R3F's `<Canvas>` for.
    if (camera instanceof THREE.PerspectiveCamera) {
      camera.fov = cameraFrame.fovDeg
      camera.updateProjectionMatrix()
    }
  }, [camera, cameraFrame])

  return null
}

function EnvironmentLighting({ environment }: { environment: SceneGraph["environment"] }) {
  const { ambient, key } = environment.lighting
  const azimuthRad = (key.azimuthDeg * Math.PI) / 180
  const elevationRad = (key.elevationDeg * Math.PI) / 180
  const distance = environment.ground.size
  const keyPosition: [number, number, number] = [
    distance * Math.cos(elevationRad) * Math.sin(azimuthRad),
    distance * Math.sin(elevationRad),
    distance * Math.cos(elevationRad) * Math.cos(azimuthRad),
  ]
  return (
    <>
      <ambientLight intensity={ambient} />
      <directionalLight position={keyPosition} intensity={key.intensity} castShadow />
    </>
  )
}

/**
 * The handle `onReady` hands back once the R3F root has created its
 * `WebGLRenderer`/`Scene`/`Camera` and mounted this component's children
 * (`CameraRig`, `EnvironmentLighting`, the ground plane, `ActorRig`s,
 * `PropMesh`es) — see `docs/architecture/03-runtime.md` §6.
 *
 * This is the seam D-02's offline export path needs:
 * `renderFrames`/`iterateFrameTimes` (`export.ts`) are a pure `t`-stepper
 * with no renderer of their own (deliberately — they stay usable from
 * tests without a GPU). A capture pass wires the two together: get this
 * handle once via `onReady`, then for each `t` from `iterateFrameTimes`,
 * re-render `PrevizCanvas` at that `t` (so `CameraRig`/`ActorRig`'s
 * `useLayoutEffect`s apply the new `evaluate()` frame to `camera`/`scene`
 * synchronously) and call `gl.render(scene, camera)` directly — never
 * through R3F's `useFrame`/rAF loop, which is preview-only and must not be
 * on the export path (a backgrounded/suspended tab, common during a long
 * export, never fires `requestAnimationFrame`).
 */
export type PrevizReadyState = {
  gl: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.Camera
}

export type PrevizCanvasProps = {
  graph: SceneGraph
  /** Playback (or capture) time in seconds; owned by the caller — see the file header. */
  t: number
  reducedMotion?: boolean
  className?: string
  style?: CSSProperties
  /**
   * Fires once, after the underlying `<Canvas>` has created its
   * `WebGLRenderer` and this component's first frame has been applied to
   * it (mirrors R3F's `<Canvas onCreated>`, scoped to the three handles
   * export/verification actually need). Not required for live preview —
   * `usePlaybackClock` + normal React re-renders already keep the scene in
   * sync — this exists for callers that need to drive rendering
   * themselves (export, and read-back verification).
   */
  onReady?: (state: PrevizReadyState) => void
}

export function PrevizCanvas({ graph, t, reducedMotion = false, className, style, onReady }: PrevizCanvasProps) {
  const frame = useMemo(() => evaluate(graph, t, { reducedMotion }), [graph, t, reducedMotion])

  return (
    <div
      className={className}
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: "#000000",
        ...style,
      }}
    >
      <div
        style={{
          aspectRatio: `${ASPECT_W} / ${ASPECT_H}`,
          height: "100%",
          maxWidth: "100%",
        }}
      >
        <Canvas
          shadows
          camera={{ fov: frame.camera.fovDeg, near: 0.1, far: 200 }}
          onCreated={(state) => onReady?.({ gl: state.gl, scene: state.scene, camera: state.camera })}
        >
          <CameraRig camera={frame.camera} />
          <EnvironmentLighting environment={graph.environment} />
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <planeGeometry args={[graph.environment.ground.size, graph.environment.ground.size]} />
            <meshStandardMaterial color={graph.environment.ground.color} />
          </mesh>
          {graph.actors.map((actor) => (
            <ActorRig key={actor.id} actor={actor} frame={frame.actors[actor.id]} />
          ))}
          {graph.props.map((prop) => (
            <PropMesh key={prop.id} prop={prop} />
          ))}
        </Canvas>
      </div>
    </div>
  )
}
