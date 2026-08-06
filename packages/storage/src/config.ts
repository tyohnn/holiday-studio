import "./server-only-guard.js"

/**
 * Config the Supabase service-role client needs (D-06). Read once by the
 * caller (app server bootstrap, or a test's support file) and passed in
 * explicitly — this module does not read `process.env` itself outside of
 * `loadStorageConfigFromEnv`, so the rest of the package stays testable
 * with fixture config instead of real env vars.
 */
export type StorageConfig = {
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
      `@previz/storage: missing required env var ${name}. ` +
        "This comes from the local Supabase stack (`supabase status -o env`) — " +
        "see supabase/README.md 'Env vars the app will need' for what each one is."
    )
  }
  return value
}

/**
 * Reads `StorageConfig` from environment variables. Throws (not a
 * `StorageError`) on missing config — this runs at startup, before there is
 * a store to return a typed error from, and a missing env var is a
 * deployment bug, not a request-time failure a caller should branch on.
 */
export function loadStorageConfigFromEnv(
  env: Record<string, string | undefined> = process.env
): StorageConfig {
  return {
    supabaseUrl: requireEnvVar(env, "SUPABASE_URL"),
    serviceRoleKey: requireEnvVar(env, "SUPABASE_SERVICE_ROLE_KEY"),
  }
}
