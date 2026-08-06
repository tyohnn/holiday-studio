import "./server-only-guard"

/**
 * Config the Supabase service-role client needs to write analytics events.
 * Mirrors `packages/storage/src/config.ts` exactly (same env vars — both
 * packages read the same local Supabase stack, D-06) so a caller that
 * already loaded `StorageConfig` doesn't need a second, differently-named
 * pair of env vars for analytics.
 */
export type AnalyticsConfig = {
  /** Local API URL from `supabase status` (`API_URL`), e.g. http://127.0.0.1:54331. */
  supabaseUrl: string
  /**
   * Service role key from `supabase status` (`SERVICE_ROLE_KEY`). Bypasses
   * RLS — never send this to a browser (see server-only-guard.ts).
   */
  serviceRoleKey: string
}

function requireEnvVar(
  env: Record<string, string | undefined>,
  name: "SUPABASE_URL" | "SUPABASE_SERVICE_ROLE_KEY"
): string {
  const value = env[name]
  if (!value) {
    throw new Error(
      `@previz/analytics: missing required env var ${name}. ` +
        "This comes from the local Supabase stack (`supabase status -o env`) — " +
        "see supabase/README.md 'Env vars the app will need' for what each one is."
    )
  }
  return value
}

/**
 * Reads `AnalyticsConfig` from environment variables. Throws (not a
 * swallowed error) on missing config — this runs at startup, before there
 * is a sink to report a failure through, and a missing env var is a
 * deployment bug, not a request-time failure a caller should branch on.
 * (This is the one place in this package that is allowed to throw — see
 * `track()` in `sink.ts` for why everything downstream of a constructed
 * sink must not.)
 */
export function loadAnalyticsConfigFromEnv(
  env: Record<string, string | undefined> = process.env
): AnalyticsConfig {
  return {
    supabaseUrl: requireEnvVar(env, "SUPABASE_URL"),
    serviceRoleKey: requireEnvVar(env, "SUPABASE_SERVICE_ROLE_KEY"),
  }
}
