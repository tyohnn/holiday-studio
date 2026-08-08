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

import { createProjectStore } from "../../src/project-store"
import type { ProjectStore } from "../../src/types"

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

/**
 * Same backing DB, but with a short `idempotencyWindowMs` (see
 * `project-store.ts`'s `DEFAULT_IDEMPOTENCY_WINDOW_MS` — production uses
 * 10s). Exists so `projects.test.ts`'s "a legitimate resubmit after the
 * window elapses creates a new project" case can prove the window actually
 * expires without a real multi-second `setTimeout` in the suite.
 */
export const IDEMPOTENCY_TEST_WINDOW_MS = 200
export const storeWithShortIdempotencyWindow: ProjectStore = createProjectStore(
  rawClient,
  { idempotencyWindowMs: IDEMPOTENCY_TEST_WINDOW_MS }
)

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
 * Deletes projects by id for test cleanup, going through the raw client
 * (not `ProjectStore.deleteProject`) since it needs to reap fixtures
 * regardless of which session owns them.
 *
 * Historical note: `scene_versions` has a trigger that unconditionally
 * rejected UPDATE/DELETE (F-PS-007 append-only,
 * `supabase/migrations/20260806073121_create_scene_versions.sql`), and that
 * trigger used to fire for cascade-issued deletes too — so a project with
 * *any* version was undeletable. `supabase/migrations/20260806095858_*.sql`
 * fixed the trigger to distinguish "the parent project is already gone
 * (cascade)" from "a caller is trying to rewrite history directly", so
 * project deletion with versions now works end to end — see
 * `projects.test.ts`'s `deleteProject` suite, which proves the cascade
 * (including a project that also has a live share) rather than trusting
 * this comment.
 *
 * The `/append-only/i` tolerance below is now dead in the ordinary case
 * (it would only fire if that migration's fix ever regressed) but is kept
 * as a defensive guard rather than removed, so a regression shows up as a
 * loud assertion failure in `deleteProject` tests instead of a silent,
 * confusing test-cleanup failure here.
 *
 * Deletes one id at a time (not a single batched `IN (...)`) so a single
 * unexpected failure doesn't roll back cleanup of unrelated fixtures in the
 * same batch.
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
