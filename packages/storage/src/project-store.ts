import "./server-only-guard"

/**
 * `ProjectStore` implementation (D-06). Ownership is enforced *here*, not
 * in RLS — the schema deliberately has zero permissive policies for
 * `anon`/`authenticated` and is accessed exclusively via the service role
 * key (see the RLS comment block in
 * `supabase/migrations/20260806073119_create_projects.sql`), so every
 * method below that reads or writes a specific project takes an
 * `ownerSessionId` and filters on it before doing anything else.
 * `resolveShare` is the one deliberate exception (see its doc comment in
 * `types.ts`): a live share token is itself the credential for read-only
 * playback of one pinned version, and it must never expose the owner
 * session id or an edit path.
 */

import { restoreForward, type Version } from "@previz/scene-graph"
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js"

import { createSupabaseServiceClient } from "./client"
import { loadStorageConfigFromEnv } from "./config"
import { err, ok, type StorageResult } from "./errors"
import { mintOpaqueToken } from "./internal/opaque-token"
import {
  parsePublicProjectRow,
  parseProjectRow,
  parseShareRow,
  parseVersionRow,
  ProjectStatusSchema,
  type Project,
} from "./rows"
import type {
  CreateProjectInput,
  ProjectStatus,
  ProjectStore,
  PublicProject,
  ResolvedShare,
  RestoreVersionInput,
  ShareToken,
} from "./types"

const PROJECTS_TABLE = "projects"
const SCENE_VERSIONS_TABLE = "scene_versions"
const SHARES_TABLE = "shares"

/** Postgres unique_violation (see PostgreSQL Errors Appendix A.1). */
const PG_UNIQUE_VIOLATION = "23505"

/** 192 bits, matching `shares.token`'s intended entropy — see `createShare`'s comment on why this layer mints the token instead of relying on the column default. */
const SHARE_TOKEN_BYTES = 24

function dbError<T>(op: string, error: PostgrestError): StorageResult<T> {
  return err({ kind: "db_error", op, message: error.message })
}

export function createProjectStore(client: SupabaseClient): ProjectStore {
  async function getProject(
    id: string,
    ownerSessionId: string
  ): Promise<StorageResult<Project | null>> {
    const { data, error } = await client
      .from(PROJECTS_TABLE)
      .select()
      .eq("id", id)
      .eq("owner_session_id", ownerSessionId)
      .maybeSingle()

    if (error) return dbError("getProject", error)
    if (!data) return ok(null)

    const parsed = parseProjectRow(data)
    if (!parsed.ok) return parsed
    return ok(parsed.value)
  }

  /** Shared ownership gate for every project-scoped mutation/listing below. */
  async function requireOwnedProject(
    op: string,
    projectId: string,
    ownerSessionId: string
  ): Promise<StorageResult<Project>> {
    const result = await getProject(projectId, ownerSessionId)
    if (!result.ok) return result
    if (!result.value) {
      return err({
        kind: "not_found",
        entity: "project",
        id: projectId,
        message: `${op}: no project "${projectId}" owned by this session.`,
      })
    }
    return ok(result.value)
  }

  async function createProject(
    input: CreateProjectInput
  ): Promise<StorageResult<Project>> {
    const { data, error } = await client
      .from(PROJECTS_TABLE)
      .insert({
        owner_session_id: input.ownerSessionId,
        title: input.title,
        source_prompt: input.sourcePrompt,
        status: input.status ?? "draft",
      })
      .select()
      .single()

    if (error) return dbError("createProject", error)
    return parseProjectRow(data)
  }

  async function listProjects(
    ownerSessionId: string
  ): Promise<StorageResult<Project[]>> {
    const { data, error } = await client
      .from(PROJECTS_TABLE)
      .select()
      .eq("owner_session_id", ownerSessionId)
      // F-PS-010: "최근 수정 순으로 목록이 표시된다."
      .order("updated_at", { ascending: false })

    if (error) return dbError("listProjects", error)

    const projects: Project[] = []
    for (const row of data ?? []) {
      const parsed = parseProjectRow(row)
      if (!parsed.ok) return parsed
      projects.push(parsed.value)
    }
    return ok(projects)
  }

  async function updateProjectStatus(
    projectId: string,
    ownerSessionId: string,
    status: ProjectStatus
  ): Promise<StorageResult<Project>> {
    const owned = await requireOwnedProject(
      "updateProjectStatus",
      projectId,
      ownerSessionId
    )
    if (!owned.ok) return owned

    // Defense in depth against the same set `projects_status_check`
    // enforces in the DB (rows.ts): reject here, with a StorageError the
    // caller can branch on, instead of relying solely on a callers-must-not-
    // lie-to-TypeScript cast to reach a raw Postgres check-violation.
    const parsedStatus = ProjectStatusSchema.safeParse(status)
    if (!parsedStatus.success) {
      return err({
        kind: "conflict",
        entity: "project",
        message:
          `updateProjectStatus: invalid status "${String(status)}" — ` +
          `must be one of ${ProjectStatusSchema.options.join(", ")}.`,
      })
    }

    // No `.eq("owner_session_id", ...)` filter here: requireOwnedProject
    // above already proved this session owns projectId (same pattern as
    // revokeShare's post-ownership-check update). `updated_at` is bumped by
    // the existing `projects_set_updated_at` trigger
    // (supabase/migrations/20260806073119_create_projects.sql) — this
    // method does not set it itself.
    const { data, error } = await client
      .from(PROJECTS_TABLE)
      .update({ status: parsedStatus.data })
      .eq("id", projectId)
      .select()
      .single()

    if (error) return dbError("updateProjectStatus", error)
    return parseProjectRow(data)
  }

  async function deleteProject(
    projectId: string,
    ownerSessionId: string
  ): Promise<StorageResult<void>> {
    const owned = await requireOwnedProject(
      "deleteProject",
      projectId,
      ownerSessionId
    )
    if (!owned.ok) return owned

    // Cascades to scene_versions and shares (DB-level `on delete cascade`,
    // supabase/migrations/20260806095858_*.sql — that migration is also
    // what made the cascade survive scene_versions' append-only trigger).
    const { error } = await client
      .from(PROJECTS_TABLE)
      .delete()
      .eq("id", projectId)

    if (error) return dbError("deleteProject", error)
    return ok(undefined)
  }

  function toVersionInsert(projectId: string, version: Version) {
    return {
      id: version.id,
      project_id: projectId,
      seq: version.seq,
      graph: version.graph,
      origin: version.origin,
      clamp_reports: version.clampReports,
      created_at: version.createdAt,
    }
  }

  /** Shared insert path for `appendVersion` and `restoreVersion` — both end in "write a fully-formed `Version`". */
  async function insertVersion(
    op: string,
    projectId: string,
    version: Version
  ): Promise<StorageResult<Version>> {
    const { data, error } = await client
      .from(SCENE_VERSIONS_TABLE)
      .insert(toVersionInsert(projectId, version))
      .select()
      .single()

    if (error) {
      if (error.code === PG_UNIQUE_VIOLATION) {
        return err({
          kind: "conflict",
          entity: "scene_version",
          message: `${op}: version seq ${version.seq} already exists for project "${projectId}" (${error.message}).`,
        })
      }
      return dbError(op, error)
    }
    return parseVersionRow(data)
  }

  async function appendVersion(
    projectId: string,
    ownerSessionId: string,
    version: Version
  ): Promise<StorageResult<Version>> {
    const owned = await requireOwnedProject(
      "appendVersion",
      projectId,
      ownerSessionId
    )
    if (!owned.ok) return owned

    if (version.projectId !== projectId) {
      return err({
        kind: "conflict",
        entity: "scene_version",
        message: `appendVersion: version.projectId ("${version.projectId}") does not match the projectId argument ("${projectId}").`,
      })
    }

    return insertVersion("appendVersion", projectId, version)
  }

  async function listVersions(
    projectId: string,
    ownerSessionId: string
  ): Promise<StorageResult<Version[]>> {
    const owned = await requireOwnedProject(
      "listVersions",
      projectId,
      ownerSessionId
    )
    if (!owned.ok) return owned

    const { data, error } = await client
      .from(SCENE_VERSIONS_TABLE)
      .select()
      .eq("project_id", projectId)
      .order("seq", { ascending: true })

    if (error) return dbError("listVersions", error)

    const versions: Version[] = []
    for (const row of data ?? []) {
      const parsed = parseVersionRow(row)
      if (!parsed.ok) return parsed
      versions.push(parsed.value)
    }
    return ok(versions)
  }

  async function restoreVersion(
    input: RestoreVersionInput
  ): Promise<StorageResult<Version>> {
    const owned = await requireOwnedProject(
      "restoreVersion",
      input.projectId,
      input.ownerSessionId
    )
    if (!owned.ok) return owned

    const history = await listVersions(input.projectId, input.ownerSessionId)
    if (!history.ok) return history

    // The actual restore rule lives in @previz/scene-graph (D-03/01-scene-graph.md
    // §5) — this layer only fetches history and persists the result.
    const restored = restoreForward(history.value, input.versionId, {
      newVersionId: input.newVersionId,
      createdAt: input.createdAt,
    })
    if (!restored.ok) {
      return err({
        kind: "not_found",
        entity: "scene_version",
        id: input.versionId,
        message: `restoreVersion: ${restored.message}`,
      })
    }

    return insertVersion("restoreVersion", input.projectId, restored.version)
  }

  async function createShare(
    projectId: string,
    ownerSessionId: string,
    versionId: string
  ): Promise<StorageResult<ShareToken>> {
    const owned = await requireOwnedProject(
      "createShare",
      projectId,
      ownerSessionId
    )
    if (!owned.ok) return owned

    const { data: versionRow, error: versionError } = await client
      .from(SCENE_VERSIONS_TABLE)
      .select("id")
      .eq("id", versionId)
      .eq("project_id", projectId)
      .maybeSingle()

    if (versionError) return dbError("createShare", versionError)
    if (!versionRow) {
      return err({
        kind: "not_found",
        entity: "scene_version",
        id: versionId,
        message: `createShare: no version "${versionId}" on project "${projectId}".`,
      })
    }

    // Deliberately not relying on shares.token's column default
    // (`encode(gen_random_bytes(24), 'base64url')` —
    // supabase/migrations/20260806073122_create_shares.sql): `'base64url'`
    // as an `encode()` argument requires PostgreSQL 18, and this repo's
    // local Supabase stack runs PostgreSQL 17.6, so that default currently
    // raises `unrecognized encoding: "base64url"` on every insert. Minting
    // the token here (same entropy/encoding) sidesteps the broken default
    // entirely instead of depending on a Postgres-version bump.
    const token = mintOpaqueToken(SHARE_TOKEN_BYTES)

    const { data, error } = await client
      .from(SHARES_TABLE)
      .insert({ token, project_id: projectId, version_id: versionId })
      .select()
      .single()

    if (error) return dbError("createShare", error)
    return parseShareRow(data)
  }

  async function revokeShare(
    token: string,
    ownerSessionId: string
  ): Promise<StorageResult<void>> {
    const notFound = (): StorageResult<void> =>
      err({
        kind: "not_found",
        entity: "share",
        id: token,
        message: "revokeShare: no share for this token owned by this session.",
      })

    const { data: shareRow, error: shareError } = await client
      .from(SHARES_TABLE)
      .select()
      .eq("token", token)
      .maybeSingle()

    if (shareError) return dbError("revokeShare", shareError)
    if (!shareRow) return notFound()

    const parsedShare = parseShareRow(shareRow)
    if (!parsedShare.ok) return parsedShare

    const owned = await requireOwnedProject(
      "revokeShare",
      parsedShare.value.projectId,
      ownerSessionId
    )
    // Mask existence from a non-owner: report exactly like an unknown
    // token, not "forbidden" (which would confirm the token is real).
    if (!owned.ok) return notFound()

    const { error } = await client
      .from(SHARES_TABLE)
      .update({ revoked_at: new Date().toISOString() })
      // Idempotent: only touches the row if it's still live. Revoking an
      // already-revoked token is a no-op success, not an error.
      .is("revoked_at", null)
      .eq("token", token)

    if (error) return dbError("revokeShare", error)
    return ok(undefined)
  }

  async function resolveShare(
    token: string
  ): Promise<StorageResult<ResolvedShare | null>> {
    const { data: shareRow, error: shareError } = await client
      .from(SHARES_TABLE)
      .select()
      .eq("token", token)
      .is("revoked_at", null)
      .maybeSingle()

    if (shareError) return dbError("resolveShare", shareError)
    // Unknown token and revoked token look identical to a visitor
    // (F-PS-009 예외 처리) — both simply resolve to nothing.
    if (!shareRow) return ok(null)

    const parsedShare = parseShareRow(shareRow)
    if (!parsedShare.ok) return parsedShare

    const { data: projectRow, error: projectError } = await client
      .from(PROJECTS_TABLE)
      .select("id, title")
      .eq("id", parsedShare.value.projectId)
      .maybeSingle()

    if (projectError) return dbError("resolveShare", projectError)
    if (!projectRow) {
      return err({
        kind: "not_found",
        entity: "project",
        id: parsedShare.value.projectId,
        message: "resolveShare: the share token's project no longer exists.",
      })
    }

    const publicProject: StorageResult<PublicProject> =
      parsePublicProjectRow(projectRow)
    if (!publicProject.ok) return publicProject

    const { data: versionRow, error: versionError } = await client
      .from(SCENE_VERSIONS_TABLE)
      .select()
      .eq("id", parsedShare.value.versionId)
      .maybeSingle()

    if (versionError) return dbError("resolveShare", versionError)
    if (!versionRow) {
      return err({
        kind: "not_found",
        entity: "scene_version",
        id: parsedShare.value.versionId,
        message: "resolveShare: the share token's version no longer exists.",
      })
    }

    const parsedVersion = parseVersionRow(versionRow)
    if (!parsedVersion.ok) return parsedVersion

    return ok({ project: publicProject.value, version: parsedVersion.value })
  }

  async function listShares(
    projectId: string,
    ownerSessionId: string
  ): Promise<StorageResult<ShareToken[]>> {
    const owned = await requireOwnedProject(
      "listShares",
      projectId,
      ownerSessionId
    )
    if (!owned.ok) return owned

    // No `.is("revoked_at", null)` here on purpose — see types.ts's doc
    // comment: this method is the *history* view (live + revoked), unlike
    // getShareForVersion below.
    const { data, error } = await client
      .from(SHARES_TABLE)
      .select()
      .eq("project_id", projectId)
      .order("created_at", { ascending: false })

    if (error) return dbError("listShares", error)

    const shares: ShareToken[] = []
    for (const row of data ?? []) {
      const parsed = parseShareRow(row)
      if (!parsed.ok) return parsed
      shares.push(parsed.value)
    }
    return ok(shares)
  }

  async function getShareForVersion(
    projectId: string,
    versionId: string,
    ownerSessionId: string
  ): Promise<StorageResult<ShareToken | null>> {
    const owned = await requireOwnedProject(
      "getShareForVersion",
      projectId,
      ownerSessionId
    )
    if (!owned.ok) return owned

    // Duplicate-prevention is deliberately NOT enforced here (or in
    // createShare): a partial unique index on (version_id) where
    // revoked_at is null would be the right DB-level guard, but adding one
    // is a migration, and this task is schema-reads-only. Until that
    // lands, the caller (the share dialog) is expected to call this method
    // first and only call createShare when it returns null — a TOCTOU race
    // between two tabs is a real but low-stakes gap for an unlisted-link
    // MVP (worst case: two live tokens for one version, both revocable),
    // not one worth a schema change to close right now.
    //
    // `.is("revoked_at", null)` is pushed down to SQL rather than fetched
    // and filtered in JS: this is what lets Postgres satisfy the query from
    // `shares_live_token_idx` (the partial index over live tokens,
    // supabase/migrations/20260806073122_create_shares.sql) as a full scan
    // of just the live rows plus a Filter on project_id/version_id, instead
    // of scanning every revoked share too — confirmed locally with
    // `set enable_seqscan = off; explain ...`, which picks
    // "Index Scan using shares_live_token_idx on shares" for this exact
    // predicate shape. (On this repo's near-empty local table the planner's
    // cost estimate still prefers a plain Seq Scan, correctly, until the
    // table is bigger — the index is there for when it is.)
    const { data, error } = await client
      .from(SHARES_TABLE)
      .select()
      .eq("project_id", projectId)
      .eq("version_id", versionId)
      .is("revoked_at", null)
      .maybeSingle()

    if (error) return dbError("getShareForVersion", error)
    if (!data) return ok(null)

    return parseShareRow(data)
  }

  return {
    createProject,
    getProject,
    listProjects,
    updateProjectStatus,
    deleteProject,
    appendVersion,
    listVersions,
    restoreVersion,
    createShare,
    revokeShare,
    resolveShare,
    listShares,
    getShareForVersion,
  }
}

/**
 * Convenience for app wiring: reads `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`
 * from `process.env` (or the given `env` map, e.g. in a test) and builds a
 * ready-to-use `ProjectStore`. Throws on missing config — see
 * `loadStorageConfigFromEnv`.
 */
export function createProjectStoreFromEnv(
  env?: Record<string, string | undefined>
): ProjectStore {
  const config = loadStorageConfigFromEnv(env)
  const client = createSupabaseServiceClient(config)
  return createProjectStore(client)
}
