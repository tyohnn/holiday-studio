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
import { computeCreateProjectIdempotencyKey } from "./internal/idempotency-key"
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
  CreateProjectOutcome,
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
const PROJECT_IDEMPOTENCY_KEYS_TABLE = "project_idempotency_keys"

/** Postgres unique_violation (see PostgreSQL Errors Appendix A.1). */
const PG_UNIQUE_VIOLATION = "23505"

/** 192 bits, matching `shares.token`'s intended entropy — see `createShare`'s comment on why this layer mints the token instead of relying on the column default. */
const SHARE_TOKEN_BYTES = 24

/**
 * G-9a `createProject` dedupe window — see
 * `supabase/migrations/20260808020202_add_project_idempotency_key.sql`'s
 * header for the full reasoning. Short version: long enough to absorb every
 * realistic *unintentional* duplicate (double-click/double-tap before a
 * disabled state paints, two tabs on the same session firing together,
 * retried requests, races between server instances behind a load
 * balancer — all of which land within milliseconds of each other, not
 * seconds), short enough that a user who deliberately resubmits the exact
 * same prompt shortly after doesn't have to wait long for it to "take" as
 * a fresh project.
 *
 * Exported so tests (and, in principle, a caller with an unusual latency
 * profile) don't have to hardcode this number — see `createProjectStore`'s
 * second parameter.
 */
export const DEFAULT_IDEMPOTENCY_WINDOW_MS = 10_000

function dbError<T>(op: string, error: PostgrestError): StorageResult<T> {
  return err({ kind: "db_error", op, message: error.message })
}

export type CreateProjectStoreOptions = {
  /** Overrides `DEFAULT_IDEMPOTENCY_WINDOW_MS` — exists for tests that need to prove "a resubmit after the window elapses creates a new project" without a real multi-second sleep. */
  idempotencyWindowMs?: number
}

export function createProjectStore(
  client: SupabaseClient,
  options?: CreateProjectStoreOptions
): ProjectStore {
  const idempotencyWindowMs =
    options?.idempotencyWindowMs ?? DEFAULT_IDEMPOTENCY_WINDOW_MS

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

  /**
   * Looks up the `project_idempotency_keys` claim for `idempotencyKey`, if
   * any, and resolves it to "there is a live duplicate" (`Project`) or
   * "there isn't" (`null`) per the dedupe window. A claim older than the
   * window is stale — it's deleted here so the key is free for a fresh
   * claim (the "legitimate resubmit still works" requirement), rather than
   * left around to collide with a later insert forever.
   */
  async function findFreshIdempotencyClaim(
    idempotencyKey: string
  ): Promise<StorageResult<Project | null>> {
    const { data: claimRow, error: claimError } = await client
      .from(PROJECT_IDEMPOTENCY_KEYS_TABLE)
      .select("project_id, created_at")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle()

    if (claimError) return dbError("createProject", claimError)
    if (!claimRow) return ok(null)

    const ageMs = Date.now() - new Date(claimRow.created_at as string).getTime()
    if (ageMs >= idempotencyWindowMs) {
      // Stale: free the key for a new claim instead of leaving it to
      // permanently collide with every future submission of this prompt.
      // Best-effort — if this delete loses a race to another caller doing
      // the same cleanup, both deletes are no-ops on an already-gone row.
      await client
        .from(PROJECT_IDEMPOTENCY_KEYS_TABLE)
        .delete()
        .eq("idempotency_key", idempotencyKey)
      return ok(null)
    }

    const { data: projectRow, error: projectError } = await client
      .from(PROJECTS_TABLE)
      .select()
      .eq("id", claimRow.project_id as string)
      .maybeSingle()

    if (projectError) return dbError("createProject", projectError)
    // Orphaned claim (its project row is gone) shouldn't happen — the
    // claims table's `on delete cascade` on project_id removes the claim
    // when the project does — but if it ever did, treat it as "no live
    // duplicate" rather than surfacing a confusing not_found.
    if (!projectRow) return ok(null)

    return parseProjectRow(projectRow)
  }

  /**
   * F-PS-001/US-PS-001, G-9a. See `types.ts`'s `CreateProjectOutcome` and
   * this file's `DEFAULT_IDEMPOTENCY_WINDOW_MS` comment for the contract
   * and the window reasoning.
   *
   * Two-phase, race-safe without a multi-statement transaction (this
   * layer talks to Postgres over PostgREST, one statement per round trip,
   * so there's no `BEGIN`/`COMMIT` to reach for):
   *
   *  1. Check for a fresh existing claim; if found, this call is the
   *     duplicate — return the existing project, insert nothing.
   *  2. Otherwise, insert the project row, then try to claim
   *     `idempotency_key` for it.
   *     - Claim succeeds → this call was first; `status: "created"`.
   *     - Claim conflicts (23505 on the claims table's primary key) →
   *       another call's insert+claim landed in the gap between this
   *       call's step 1 and step 2 (the only race this design has to
   *       handle: both calls found no claim and both tried to create).
   *       This call lost — delete the project row it just (redundantly)
   *       created, and return the winner's project as `"duplicate"`. This
   *       is what keeps the guarantee "exactly one row" exact rather than
   *       "usually one row": step 1 alone is a check-then-act race, but
   *       the claims table's primary key is the actual arbiter, and losing
   *       that race always gets compensated.
   */
  async function createProject(
    input: CreateProjectInput
  ): Promise<StorageResult<CreateProjectOutcome>> {
    const idempotencyKey = computeCreateProjectIdempotencyKey(
      input.ownerSessionId,
      input.sourcePrompt
    )

    const fresh = await findFreshIdempotencyClaim(idempotencyKey)
    if (!fresh.ok) return fresh
    if (fresh.value) return ok({ status: "duplicate", project: fresh.value })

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
    const parsedProject = parseProjectRow(data)
    if (!parsedProject.ok) return parsedProject
    const project = parsedProject.value

    const { error: claimError } = await client
      .from(PROJECT_IDEMPOTENCY_KEYS_TABLE)
      .insert({ idempotency_key: idempotencyKey, project_id: project.id })

    if (!claimError) {
      return ok({ status: "created", project })
    }

    if (claimError.code !== PG_UNIQUE_VIOLATION) {
      // An unexpected failure claiming the key. The project row above
      // still exists but is unclaimed — a real DB/network fault here is
      // rare enough, and no worse than any other partial-write case this
      // package already surfaces as `db_error` (e.g. a version insert
      // succeeding but its parse failing), so this reports the failure
      // rather than attempting a second compensating call that could
      // itself fail.
      return dbError("createProject", claimError)
    }

    // Lost the race: another call's claim for this exact key landed first.
    // Compensate by deleting the redundant project this call just created,
    // then hand back the winner's project as the duplicate.
    await client.from(PROJECTS_TABLE).delete().eq("id", project.id)

    const winner = await findFreshIdempotencyClaim(idempotencyKey)
    if (!winner.ok) return winner
    if (winner.value) return ok({ status: "duplicate", project: winner.value })

    // The winner's claim vanished between the conflict above and this
    // re-read (e.g. it expired in that instant) — vanishingly unlikely
    // given the window is seconds wide, not milliseconds. Fail closed
    // rather than silently re-creating a project this call already
    // decided was a duplicate.
    return err({
      kind: "conflict",
      entity: "project",
      message:
        "createProject: lost an idempotency-key race but could not resolve " +
        "the winning project afterward.",
    })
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
