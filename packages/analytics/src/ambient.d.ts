/**
 * Minimal ambient declaration for the one Node.js runtime global this
 * package's source touches: `process.env`. `@types/node` is not part of
 * this package's resolvable dependency set (task constraint for
 * `packages/analytics`: no new deps beyond `zod`/`@supabase/supabase-js`,
 * and this is a leaf package with no transitive `@types/node`) — this is a
 * narrow, hand-written substitute instead of pulling in the full Node type
 * surface. Mirrors `packages/storage/src/ambient.d.ts` exactly.
 *
 * This file is never imported by anything (it's an ambient `.d.ts` with no
 * top-level `import`/`export`) and is only pulled into a TypeScript
 * program that explicitly includes `packages/analytics/src` or
 * `packages/analytics/tests` in its `include` glob — i.e. only this
 * package's own `tsc --noEmit` run (see `tsconfig.json`). A consuming app
 * with real `@types/node` (e.g. `apps/web`) resolves `@previz/analytics`
 * via its own module graph, which never pulls in this ambient file, so
 * there is no risk of it colliding with `@types/node`'s own `process`
 * declaration there.
 */

declare const process: {
  env: Record<string, string | undefined>
}
