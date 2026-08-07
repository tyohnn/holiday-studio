/**
 * Shared integration-test wiring: real Supabase clients (service role +
 * anon) against the local stack, plus a reachability check. Mirrors
 * `packages/storage/tests/support/store.ts`.
 *
 * `process.env.SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`/`SUPABASE_ANON_KEY`
 * are populated by `../../vitest.config.ts`'s `test.env`, which reads
 * `.env.test` — this file itself does no file I/O.
 */

import { createClient, type SupabaseClient } from "@supabase/supabase-js"

function requireTestEnvVar(
  name: "SUPABASE_URL" | "SUPABASE_SERVICE_ROLE_KEY" | "SUPABASE_ANON_KEY"
): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(
      `@previz/analytics tests need ${name}. Run \`supabase start\`, then put it in ` +
        "packages/analytics/.env.test (from `supabase status -o env`) or set it as a real env var."
    )
  }
  return value
}

export const testSupabaseUrl = requireTestEnvVar("SUPABASE_URL")
export const testServiceRoleKey = requireTestEnvVar("SUPABASE_SERVICE_ROLE_KEY")
export const testAnonKey = requireTestEnvVar("SUPABASE_ANON_KEY")

export const serviceRoleClient: SupabaseClient = createClient(
  testSupabaseUrl,
  testServiceRoleKey,
  { auth: { persistSession: false, autoRefreshToken: false } }
)

export const anonClient: SupabaseClient = createClient(testSupabaseUrl, testAnonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
})

let reachabilityChecked = false

/**
 * Fails fast with a clear, actionable message if the local Supabase stack
 * isn't reachable, instead of letting every subsequent query time out one
 * by one.
 */
export async function ensureStackReachable(): Promise<void> {
  if (reachabilityChecked) return

  const { error } = await serviceRoleClient.from("analytics_events").select("id").limit(1)
  if (error) {
    throw new Error(
      "@previz/analytics tests could not reach the local Supabase stack (or the " +
        `analytics_events table) at ${testSupabaseUrl}. Run \`supabase start\` and ` +
        `\`supabase db reset\`, then retry. Underlying error: ${error.message}`
    )
  }

  reachabilityChecked = true
}

/** Creates a minimal, valid `projects` row via the service-role client — `analytics_events.project_id` has a FK to `projects`, so every fixture event needs a real project to point at. */
export async function createTestProject(): Promise<{ id: string }> {
  const { data, error } = await serviceRoleClient
    .from("projects")
    .insert({
      owner_session_id: `sess-${globalThis.crypto.randomUUID()}`,
      title: "analytics 통합 테스트 프로젝트",
      source_prompt: "비 오는 골목에서 두 사람이 마주친다.",
    })
    .select("id")
    .single()

  if (error || !data) {
    throw new Error(`fixture setup failed to create a project: ${error?.message}`)
  }
  return data as { id: string }
}

export async function deleteTestProjects(projectIds: string[]): Promise<void> {
  if (projectIds.length === 0) return
  const { error } = await serviceRoleClient.from("projects").delete().in("id", projectIds)
  if (error) {
    throw new Error(`test cleanup failed to delete projects: ${error.message}`)
  }
}
