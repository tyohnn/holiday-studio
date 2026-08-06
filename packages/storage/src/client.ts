import "./server-only-guard.js"

import { createClient, type SupabaseClient } from "@supabase/supabase-js"

import type { StorageConfig } from "./config.js"

/**
 * Builds the service-role Supabase client `@previz/storage` uses for every
 * query. No `Database` generic is threaded through here — this repo has no
 * type-generation step for the schema (`supabase gen types` is out of
 * scope for this package), so every row is treated as `unknown` at the
 * query boundary and parsed through the zod schemas in `rows.ts` before it
 * becomes a typed `Project` / `Version` / `ShareToken`. That parse step is
 * the real type safety net, not the client's generics.
 */
export function createSupabaseServiceClient(
  config: StorageConfig
): SupabaseClient {
  return createClient(config.supabaseUrl, config.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}
