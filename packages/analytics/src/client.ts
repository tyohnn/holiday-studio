import "./server-only-guard"

import { createClient, type SupabaseClient } from "@supabase/supabase-js"

import type { AnalyticsConfig } from "./config"

/**
 * Builds the service-role Supabase client `@previz/analytics`'s Supabase
 * sink uses. Mirrors `packages/storage/src/client.ts`: no `Database`
 * generic (no `supabase gen types` step in this repo), every row is
 * treated as `unknown` at the query boundary and parsed through zod before
 * it becomes a typed value — see `sink.ts`.
 */
export function createSupabaseServiceClient(
  config: AnalyticsConfig
): SupabaseClient {
  return createClient(config.supabaseUrl, config.serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}
