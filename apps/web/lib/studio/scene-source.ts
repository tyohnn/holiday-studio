import { alleyEncounter, maxBounds, singleActorMonologue } from "@previz/scene-graph/fixtures"
import type { SceneGraph } from "@previz/scene-graph"

/**
 * TODO(F-PS-002/F-PS-007): Studio's scene-loading seam.
 *
 * This milestone is fixture-backed — the Scene Planning Agent (F-PS-002)
 * and the storage layer (F-PS-007's version store) are being built in
 * parallel and are not wired yet. `getSceneGraphForProject` is the single
 * place that stands in for "load this project's latest successful scene
 * graph version." When storage lands, this function's body is replaced
 * with a lookup (by `projectId`) against the storage driver — its
 * signature and return type should not need to change, so nothing calling
 * it (`StudioShell` and friends) should need to change either.
 *
 * Until then, it maps a few known fixture slugs to their fixture (so
 * `/studio/alley-encounter`, `/studio/single-actor-monologue`, and
 * `/studio/max-bounds` are stable, bookmarkable demo URLs), and falls back
 * to `alley-encounter` — the representative v0.1 scenario (2 actors, 3
 * shots, camera movement) — for any other id, e.g. the
 * `crypto.randomUUID()` project ids `app/actions.ts` mints today.
 */
export function getSceneGraphForProject(projectId: string): SceneGraph {
  switch (projectId) {
    case "single-actor-monologue":
      return singleActorMonologue
    case "max-bounds":
      return maxBounds
    case "alley-encounter":
    default:
      return alleyEncounter
  }
}
