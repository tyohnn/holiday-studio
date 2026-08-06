/**
 * Shared test wiring: a real `SupabaseClient` + `ProjectStore` against the
 * local Supabase stack, plus a reachability check every DB-touching test
 * file gates on with `beforeAll(ensureStackReachable)`, so a stopped stack
 * fails loudly instead of hanging or silently skipping.
 *
 * `process.env.SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` are populated by
 * `../../vitest.config.ts`'s `test.env`, which reads `.env.test` (see
 * README.md "Running tests") — this file itself does no file I/O.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js"

import { createProjectStore } from "../../src/project-store.js"
import type { ProjectStore } from "../../src/types.js"

function requireTestEnvVar(name: "SUPABASE_URL" | "SUPABASE_SERVICE_ROLE_KEY"): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(
      `@previz/storage tests need ${name}. See README.md "Running tests": ` +
        "run `supabase start`, then put it in packages/storage/.env.test " +
        "(from `supabase status -o env`) or set it as a real env var."
    )
  }
  return value
}

export const testSupabaseUrl = requireTestEnvVar("SUPABASE_URL")
export const testServiceRoleKey = requireTestEnvVar("SUPABASE_SERVICE_ROLE_KEY")

export const rawClient: SupabaseClient = createClient(
  testSupabaseUrl,
  testServiceRoleKey,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

export const store: ProjectStore = createProjectStore(rawClient)

let reachabilityChecked = false

/**
 * Fails fast with a clear, actionable message if the local Supabase stack
 * isn't reachable, instead of letting every subsequent query time out one
 * by one (hang-shaped) or letting tests report misleading failures.
 */
export async function ensureStackReachable(): Promise<void> {
  if (reachabilityChecked) return

  const { error } = await rawClient.from("projects").select("id").limit(1)
  if (error) {
    throw new Error(
      "@previz/storage tests could not reach the local Supabase stack at " +
        `${testSupabaseUrl}. Run \`supabase start\` (see supabase/README.md) ` +
        `and retry. Underlying error: ${error.message}`
    )
  }

  reachabilityChecked = true
}

/**
 * Deletes projects by id, tolerating the one failure mode that isn't a bug:
 * `projects.id` cascades to `scene_versions` (`on delete cascade`), but
 * `scene_versions` also has a trigger that unconditionally rejects
 * UPDATE/DELETE (F-PS-007 append-only, `supabase/migrations/20260806073121_create_scene_versions.sql`).
 * That trigger fires for cascade-issued deletes too, not just direct ones —
 * so once a project has *any* version, deleting the project fails, the
 * whole DELETE statement rolls back, and the project (and its rows) are
 * left in place. This is a real schema/spec tension worth flagging (see
 * the implementation report), not a workaround to hide: F-PS-010 lists
 * project deletion as in-scope, but as migrated today it is only possible
 * for a project with zero versions — which is every project except the
 * ones this test suite's own fixtures exercise.
 *
 * Deletes one id at a time (not a single batched `IN (...)`) so an
 * undeletable versioned project doesn't roll back the deletion of
 * unrelated, version-free ones in the same batch — and re-throws any
 * error that *isn't* this specific, expected rejection.
 */
export async function deleteProjects(projectIds: string[]): Promise<void> {
  for (const id of projectIds) {
    const { error } = await rawClient.from("projects").delete().eq("id", id)
    if (error && !/append-only/i.test(error.message)) {
      throw new Error(
        `test cleanup failed to delete project "${id}": ${error.message}`
      )
    }
  }
}
