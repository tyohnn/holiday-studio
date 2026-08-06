import type { Version } from "@previz/scene-graph"

import type { StorageResult } from "./errors"
import type { Project, ProjectStatus, PublicProject, ShareToken } from "./rows"

export type { Project, ProjectStatus, PublicProject, ShareToken }

export type CreateProjectInput = {
  ownerSessionId: string
  title: string
  sourcePrompt: string
  /** Defaults to `"draft"` (matches the `projects.status` column default). */
  status?: ProjectStatus
}

export type ResolvedShare = {
  project: PublicProject
  version: Version
}

export type RestoreVersionInput = {
  projectId: string
  ownerSessionId: string
  /** The version being restored *from*. */
  versionId: string
  /** Id for the brand-new version `restoreForward` creates — caller-supplied, matching `@previz/scene-graph`'s pure-function convention. */
  newVersionId: string
  /** ISO 8601, caller-supplied for the same reason. */
  createdAt: string
}

/**
 * The repository layer for Previz Studio (D-06). This is the *only* place
 * that talks to Supabase — routes/components never construct a Supabase
 * client directly.
 *
 * Deviation from D-06's literal sketch: every method that reads or writes
 * a specific project takes an explicit `ownerSessionId` (or, for
 * `resolveShare`, deliberately does not) — see project-store.ts's file
 * header for why. `appendVersion`/`restoreVersion`/`createShare`/
 * `revokeShare` return a `StorageError` (`kind: "not_found"`) when the
 * caller doesn't own the project (or the share doesn't resolve for them),
 * rather than a bare `null`, since these are mutation-shaped calls where a
 * silent no-op would violate "무응답 금지" (01-scene-graph.md §6).
 * `getProject` keeps the plain-nullable shape from D-06 because that one
 * *is* a lookup a caller is expected to branch on with `if (!project)`.
 */
export interface ProjectStore {
  createProject(input: CreateProjectInput): Promise<StorageResult<Project>>

  /** Returns `null` if no project with `id` exists, or it isn't owned by `ownerSessionId` — the two are indistinguishable on purpose (no existence leak across sessions). */
  getProject(
    id: string,
    ownerSessionId: string
  ): Promise<StorageResult<Project | null>>

  /** F-PS-010: a session's own projects, most-recently-updated first. */
  listProjects(ownerSessionId: string): Promise<StorageResult<Project[]>>

  /**
   * F-PS-010: moves a project between `draft`/`ready`/`failed` (the same
   * set the `projects_status_check` DB constraint enforces — see
   * `rows.ts`'s `ProjectStatusSchema`). Fails with `not_found` if
   * `projectId` isn't owned by `ownerSessionId` (never leaks existence).
   * `updated_at` advances via the existing `projects_set_updated_at`
   * trigger — this method does not set it itself.
   */
  updateProjectStatus(
    projectId: string,
    ownerSessionId: string,
    status: ProjectStatus
  ): Promise<StorageResult<Project>>

  /**
   * F-PS-010: deletes a project the caller owns. Cascades to its
   * `scene_versions` and `shares` rows (DB-level `on delete cascade`, see
   * `supabase/migrations/20260806095858_*.sql`). Fails with `not_found` if
   * `projectId` isn't owned by `ownerSessionId`, or doesn't exist at all —
   * the two are indistinguishable on purpose, matching every other
   * ownership-gated method here.
   */
  deleteProject(
    projectId: string,
    ownerSessionId: string
  ): Promise<StorageResult<void>>

  /** Persists `version` (already constructed via `@previz/scene-graph`'s `createVersion`). Fails with `not_found` if `projectId` isn't owned by `ownerSessionId`. */
  appendVersion(
    projectId: string,
    ownerSessionId: string,
    version: Version
  ): Promise<StorageResult<Version>>

  /** F-PS-007: full history for a project, ordered by `seq` ascending. */
  listVersions(
    projectId: string,
    ownerSessionId: string
  ): Promise<StorageResult<Version[]>>

  /** F-PS-007 restore: clones `versionId`'s graph into a brand-new latest version via `@previz/scene-graph`'s `restoreForward` — existing history rows are never touched. */
  restoreVersion(input: RestoreVersionInput): Promise<StorageResult<Version>>

  /** F-PS-009: pins `versionId` behind a new unguessable token. */
  createShare(
    projectId: string,
    ownerSessionId: string,
    versionId: string
  ): Promise<StorageResult<ShareToken>>

  /** F-PS-009: idempotent — revoking an already-revoked (or nonexistent-to-this-session) token is not an error. */
  revokeShare(
    token: string,
    ownerSessionId: string
  ): Promise<StorageResult<void>>

  /**
   * F-PS-009 playback-only resolution — **deliberately takes no
   * `ownerSessionId`**: a live share token itself is the credential. Never
   * returns the owner session id or any field not in `PublicProject`.
   * Returns `value: null` (not an error) for an unknown *or* revoked token —
   * visitors must not be able to distinguish the two (F-PS-009 예외 처리).
   */
  resolveShare(token: string): Promise<StorageResult<ResolvedShare | null>>
}
