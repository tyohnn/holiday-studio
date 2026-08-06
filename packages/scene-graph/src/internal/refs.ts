/** Shared `Ref` -> `Vec3` position resolution, used by `clamp.ts` and `patch.ts`. */

import type { Actor, Prop, Ref, SceneGraph, Vec3 } from "../schema.js"

export function resolveRefPosition(
  ref: Ref,
  graph: Pick<SceneGraph, "actors" | "props">
): Vec3 | null {
  if (ref.kind === "point") return ref.at
  if (ref.kind === "actor") {
    const actor = graph.actors.find((a: Actor) => a.id === ref.ref)
    return actor?.start.position ?? null
  }
  const prop = graph.props.find((p: Prop) => p.id === ref.ref)
  return prop?.position ?? null
}
