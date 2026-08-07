import type { ProjectStore } from "@previz/storage"

/**
 * Resolves a `Version.seq` from its id, for the handful of analytics
 * properties that need `scene_versions.seq` (F-PS-011: `share_created`'s
 * `version_seq`, `version_restored`'s `restored_from_version_seq`,
 * `export_*`'s `version_seq`) but whose call site only carries a
 * `versionId` string. `ProjectStore` has no single-version lookup, so this
 * goes through `listVersions` and finds the match — best-effort, `null` on
 * any failure (not-found, storage error) so a caller can skip emitting the
 * event rather than fail the user-facing action over it.
 */
export async function findVersionSeq(
  store: ProjectStore,
  projectId: string,
  ownerSessionId: string,
  versionId: string
): Promise<number | null> {
  const versions = await store.listVersions(projectId, ownerSessionId)
  if (!versions.ok) return null
  return versions.value.find((version) => version.id === versionId)?.seq ?? null
}
