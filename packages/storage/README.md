# @previz/storage

Repository layer for Previz Studio (D-06,
[`docs/architecture/00-decisions.md`](../../docs/architecture/00-decisions.md)).
Server-only — see `src/server-only-guard.ts`. Ownership (the anonymous
`ps_sid` session, D-01) is enforced here, not in RLS; see
`src/project-store.ts`'s file header and `supabase/README.md`'s "RLS and
the service-role model" for why.

## Running tests

The tests in `tests/` are integration tests against a real, local Supabase
Postgres — not mocks. They need the local docker stack up:

```bash
supabase start
```

Then give the tests two env vars, either as real environment variables or
in a gitignored `packages/storage/.env.test` file (loaded by
`vitest.config.ts`; real env vars, if set, always win over the file):

```
SUPABASE_URL=<API_URL from `supabase status -o env`>
SUPABASE_SERVICE_ROLE_KEY=<SERVICE_ROLE_KEY from `supabase status -o env`>
```

```bash
supabase status -o env   # prints both values for the running local stack
pnpm test                # or: pnpm exec vitest run
```

If the stack isn't reachable, every test file fails immediately with a
clear message telling you to run `supabase start` — tests never hang or
silently skip on a missing stack.

Each test creates and cleans up its own fixtures (fresh random
`ownerSessionId`/project per test — see `tests/support/fixtures.ts`); none
of them depend on `supabase/seed.sql`. One exception, by construction, not
by choice: a project that had any `scene_versions` row appended to it
can't be deleted afterward — see the big comment on `deleteProjects` in
`tests/support/store.ts` for why (the append-only trigger blocks even the
cascade delete `projects` -> `scene_versions` would otherwise perform).
That's a real schema/spec tension, not a test bug; it's called out in the
implementation report too.

## Known issues in the current migrations (out of scope here — `supabase/` is off-limits to this package)

Found while integration-testing this package against the local stack.
Neither is fixed by anything in `packages/storage` — both are documented
here so a `supabase db reset` doesn't reintroduce a confusing failure with
no obvious cause. See the implementation report for full detail.

1. **`service_role` has no base table grants.** `supabase/migrations/*.sql`
   enable RLS with zero policies and rely on the service role bypassing
   RLS entirely (by design — see `supabase/README.md`). But *after a clean
   `supabase db reset`*, `service_role` also has no `SELECT`/`INSERT`/
   `UPDATE`/`DELETE` grant on `projects`/`scene_versions`/`shares` at all —
   confirmed with `\dp public.projects` et al. against a freshly-reset
   local DB. GRANT is checked before RLS, so every query through
   PostgREST/`supabase-js` with the service role key fails with
   `permission denied for table ...`, independent of RLS. Until a
   migration adds the grant, apply it by hand after every
   `supabase db reset`:
   ```sql
   grant select, insert, update, delete
     on public.projects, public.scene_versions, public.shares
     to service_role;
   ```
2. **`shares.token`'s column default can't run on this stack's Postgres
   version.** `supabase/migrations/20260806073122_create_shares.sql`
   defaults `token` to `encode(gen_random_bytes(24), 'base64url')`, but
   `'base64url'` as an `encode()` argument requires PostgreSQL 18 — this
   project's local stack runs PostgreSQL 17.6 (`select version()`), so
   the default fails on every insert with
   `unrecognized encoding: "base64url"`. `createShare` (`src/project-store.ts`)
   works around this by always supplying an explicit `token` itself
   (`src/internal/opaque-token.ts` — same 192-bit entropy, same encoding),
   so the broken column default is never invoked. This is safe regardless
   of whether the migration is ever fixed, but the column default itself
   stays non-functional until someone either bumps the pinned Postgres
   version or changes the default to something PG17-compatible.

## Local-only env values, never committed

`SUPABASE_SERVICE_ROLE_KEY` bypasses Row Level Security. The values from a
local `supabase start` stack are meaningless outside this machine (they're
regenerated on every reset), but `.env.test` is still gitignored (see
`.gitignore` here, plus the repo-wide `.env*` rule) — never put real
values in a committed file.
