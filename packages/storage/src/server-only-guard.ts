/**
 * @previz/storage is server-only (D-06): it is constructed with the
 * Supabase *service role* key, which bypasses RLS entirely and must never
 * reach a browser bundle.
 *
 * The `server-only` package is not part of this workspace's installed
 * dependency set (task constraint for this package: no new deps), so this
 * module is the enforcement mechanism instead of `import "server-only"`.
 * Every other module in this package that touches the Supabase client
 * imports this file first for its side effect: if evaluated in a context
 * that looks like a browser (`window` defined), it throws immediately
 * instead of quietly shipping a service-role key to the client.
 *
 * If `server-only` becomes an allowed dependency later, prefer
 * `import "server-only"` at the top of this file *in addition to* the
 * runtime check below — it gives a build-time bundler error instead of a
 * runtime one, which is strictly better, but the runtime check should stay
 * as a defense-in-depth backstop either way.
 */

declare const window: unknown

if (typeof window !== "undefined") {
  throw new Error(
    "@previz/storage is server-only and must not be imported into client-side code. " +
      "It is constructed with the Supabase service role key (see docs/architecture/00-decisions.md D-06), " +
      "which bypasses Row Level Security and must never reach a browser bundle."
  )
}
