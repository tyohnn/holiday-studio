import { alleyEncounter, maxBounds, singleActorMonologue } from "@previz/scene-graph/fixtures"
import type { SceneGraph, Version } from "@previz/scene-graph"
import { createProjectStoreFromEnv } from "@previz/storage"

/**
 * Studio's scene-loading seam. Originally fixture-only
 * (`TODO(F-PS-002/F-PS-007)`); now backed by `@previz/storage` for real
 * projects, with the three fixture slugs kept reachable as stable,
 * bookmarkable demo URLs (task spec item 5: "Keep the fixture path
 * reachable for the three demo slugs").
 */

const FIXTURE_SLUGS = ["alley-encounter", "single-actor-monologue", "max-bounds"] as const
export type FixtureSlug = (typeof FIXTURE_SLUGS)[number]

function isFixtureSlug(id: string): id is FixtureSlug {
  return (FIXTURE_SLUGS as readonly string[]).includes(id)
}

/**
 * Pure, sync fixture resolver — kept for anything that only ever needs a
 * demo graph (and for `tests/scene-source.test.ts`'s existing coverage of
 * the fixture-mapping behavior). Falls back to `alley-encounter` for any
 * non-fixture id, same as before; real project ids go through
 * `loadSceneSource` instead, which is async (it hits storage).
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

export type SceneSource =
  /** One of the three fixed demo slugs — always has a graph, never persisted, read-only in Studio. */
  | { kind: "fixture"; graph: SceneGraph }
  /** A real project with at least one stored version. */
  | { kind: "stored"; graph: SceneGraph; versions: Version[]; latestVersionId: string }
  /** A real project that exists but has no version yet — generation is presumably still in flight (Compose just redirected here). */
  | { kind: "pending" }
  /** No project by this id owned by this session (or no session at all yet). */
  | { kind: "not_found" }

/**
 * Loads what Studio should render for `projectId`: a fixture (demo slugs),
 * a stored project's latest version + full history (F-PS-007), a "pending"
 * state for a just-created project with no version yet, or "not_found".
 *
 * `ownerSessionId` is `null` when the request has no valid `ps_sid` cookie
 * yet — that can only mean "not this session's project" for a real
 * project id, but fixtures don't need a session at all.
 */
export async function loadSceneSource(
  projectId: string,
  ownerSessionId: string | null
): Promise<SceneSource> {
  if (isFixtureSlug(projectId)) {
    return { kind: "fixture", graph: getSceneGraphForProject(projectId) }
  }

  if (!ownerSessionId) {
    return { kind: "not_found" }
  }

  const store = createProjectStoreFromEnv()

  const project = await store.getProject(projectId, ownerSessionId)
  if (!project.ok || !project.value) {
    return { kind: "not_found" }
  }

  const versions = await store.listVersions(projectId, ownerSessionId)
  if (!versions.ok || versions.value.length === 0) {
    return { kind: "pending" }
  }

  // listVersions orders by seq ascending (project-store.ts) — the last
  // entry is the latest.
  const latest = versions.value[versions.value.length - 1]!
  return {
    kind: "stored",
    graph: latest.graph,
    versions: versions.value,
    latestVersionId: latest.id,
  }
}
