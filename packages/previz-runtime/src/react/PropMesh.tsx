/**
 * Applies a `Prop` (static scene-graph data, not `FrameState` — props
 * don't animate) to a three.js mesh. `kind` -> geometry per the comment on
 * `PropSchema.size` in `@previz/scene-graph`: "box=whd, cylinder=[r,h,r],
 * sphere=[r,r,r], plane=[w,1,d]".
 *
 * `03-runtime.md` doesn't say whether `prop.position` is the prop's ground
 * anchor or its geometric center; box/cylinder/sphere are rendered with
 * `position` as the *base* (lifted by half their height/radius) since
 * that's what makes fixture props like `prop_lamp` (a 3m cylinder at
 * `position.y = 0`) sit on the ground instead of being half-buried in it.
 * `plane` has no such lift — it's a ground decal (see `prop_puddle`).
 */

import { useMemo } from "react"
import * as THREE from "three"
import type { Prop } from "@previz/scene-graph"

export type PropMeshProps = { prop: Prop }

const CYLINDER_RADIAL_SEGMENTS = 16
const SPHERE_WIDTH_SEGMENTS = 16
const SPHERE_HEIGHT_SEGMENTS = 12

function buildGeometry(prop: Prop): { geometry: THREE.BufferGeometry; liftY: number } {
  const [sx, sy, sz] = prop.size
  switch (prop.kind) {
    case "box":
      return { geometry: new THREE.BoxGeometry(sx, sy, sz), liftY: sy / 2 }
    case "cylinder":
      return {
        geometry: new THREE.CylinderGeometry(sx, sx, sy, CYLINDER_RADIAL_SEGMENTS),
        liftY: sy / 2,
      }
    case "sphere":
      return {
        geometry: new THREE.SphereGeometry(sx, SPHERE_WIDTH_SEGMENTS, SPHERE_HEIGHT_SEGMENTS),
        liftY: sx,
      }
    case "plane":
      return { geometry: new THREE.PlaneGeometry(sx, sz), liftY: 0 }
  }
}

export function PropMesh({ prop }: PropMeshProps) {
  const { geometry, liftY } = useMemo(() => buildGeometry(prop), [prop])
  const isPlane = prop.kind === "plane"

  return (
    <mesh
      geometry={geometry}
      position={[prop.position[0], prop.position[1] + liftY, prop.position[2]]}
      rotation={isPlane ? [-Math.PI / 2, 0, prop.rotationY] : [0, prop.rotationY, 0]}
      castShadow
      receiveShadow
    >
      <meshStandardMaterial color={prop.color} />
    </mesh>
  )
}
