/**
 * Version history (§5, F-PS-007). Append-only: `restoreForward` never
 * deletes or rewrites history, it clones the target graph into a brand
 * new, latest version.
 *
 * Both helpers are pure — they take an `id`/`createdAt` from the caller
 * rather than generating one internally (`crypto.randomUUID()`, `Date.now()`
 * would make them impure and untestable-by-equality), and neither mutates
 * the `history` array passed in.
 */

import type { ClampReport } from "./clamp.js"
import type { PatchOp } from "./patch.js"
import type { SceneGraph } from "./schema.js"

export type VersionOrigin =
  | { kind: "generate"; prompt: string }
  | { kind: "revise"; prompt: string; ops: PatchOp[] }
  | { kind: "restore"; fromVersionId: string }

export type Version = {
  id: string
  projectId: string
  /** 1-based, increasing per project. */
  seq: number
  graph: SceneGraph
  origin: VersionOrigin
  clampReports: ClampReport[]
  /** ISO 8601. */
  createdAt: string
}

/**
 * Constructs the next `Version` for a project. `seq` is derived from the
 * highest existing `seq` for `projectId` in `history` (1 if there is none)
 * — `history` is read, never mutated; the caller appends the result.
 */
export function createVersion(params: {
  id: string
  projectId: string
  history: readonly Version[]
  graph: SceneGraph
  origin: VersionOrigin
  clampReports?: ClampReport[]
  createdAt: string
}): Version {
  const maxSeq = params.history
    .filter((v) => v.projectId === params.projectId)
    .reduce((max, v) => Math.max(max, v.seq), 0)

  return {
    id: params.id,
    projectId: params.projectId,
    seq: maxSeq + 1,
    graph: params.graph,
    origin: params.origin,
    clampReports: params.clampReports ?? [],
    createdAt: params.createdAt,
  }
}

export type RestoreResult =
  | { ok: true; version: Version }
  | { ok: false; message: string }

/**
 * Restores `versionId` from `history` by cloning its graph into a new
 * *latest* version (`origin.kind === "restore"`) — it does not delete or
 * modify any existing entry in `history`. Returns the new `Version` for
 * the caller to append; does not mutate `history` itself (US-PS-007).
 */
export function restoreForward(
  history: readonly Version[],
  versionId: string,
  params: { newVersionId: string; createdAt: string }
): RestoreResult {
  const target = history.find((v) => v.id === versionId)
  if (!target) {
    return {
      ok: false,
      message: `version "${versionId}" was not found in history.`,
    }
  }

  const version = createVersion({
    id: params.newVersionId,
    projectId: target.projectId,
    history,
    graph: structuredClone(target.graph),
    origin: { kind: "restore", fromVersionId: target.id },
    clampReports: [],
    createdAt: params.createdAt,
  })

  return { ok: true, version }
}
