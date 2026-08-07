/**
 * @previz/analytics is server-only, for the same reason `@previz/storage`
 * is (see `packages/storage/src/server-only-guard.ts`, D-06): its Supabase
 * sink is constructed with the service role key, which bypasses RLS
 * entirely and must never reach a browser bundle. `analytics_events` has
 * zero policies for `anon`/`authenticated` (see the migration) — only the
 * service role can write to it — so any code path that tried to construct
 * `createSupabaseAnalyticsSink` in a browser would either throw here first,
 * or (worse, if this guard didn't exist) ship a service-role key to the
 * client.
 *
 * `NoopAnalyticsSink` and the in-memory test sink do NOT import this file —
 * they touch no Supabase client and are safe to import anywhere (including
 * a future client bundle that wants a local no-op sink before a page has
 * decided whether to report events at all). Only `client.ts` (and anything
 * that imports it, e.g. `sink.ts`'s Supabase sink) pulls this guard in.
 *
 * The `server-only` package is not part of this workspace's installed
 * dependency set (task constraint for this package: no new deps beyond
 * `zod`/`@supabase/supabase-js`), so this module is the enforcement
 * mechanism instead of `import "server-only"`. If `server-only` becomes an
 * allowed dependency later, prefer `import "server-only"` at the top of
 * this file *in addition to* the runtime check below — it gives a
 * build-time bundler error instead of a runtime one, which is strictly
 * better, but the runtime check should stay as a defense-in-depth backstop
 * either way.
 */

declare const window: unknown

if (typeof window !== "undefined") {
  throw new Error(
    "@previz/analytics's Supabase sink is server-only and must not be imported into " +
      "client-side code. It is constructed with the Supabase service role key (see " +
      "docs/architecture/00-decisions.md D-06), which bypasses Row Level Security and " +
      "must never reach a browser bundle. Use the no-op or in-memory sink on the client."
  )
}
