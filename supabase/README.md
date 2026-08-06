# Supabase — Previz Studio v0.1

Local-first Postgres for Previz Studio. See `AGENTS.md` §"개발 규율" for the binding
rules this directory follows; this file is the how-to.

## Start / stop the stack

```bash
supabase start   # boots the local docker stack (Postgres, Studio, Auth, Storage, ...)
supabase status  # prints URLs + local keys for the running stack
supabase stop     # stops the stack (add --no-backup to also drop the volume)
```

Requires Docker running locally. We never point the CLI at a remote/hosted
project during development — `supabase start` only ever talks to the local
docker stack (D-06).

### Ports are shifted +10 from the CLI defaults

This machine can have more than one local Supabase stack running at once (one
per checked-out project). To avoid colliding with another project's stack on
the default ports (54321-54329), every port in `config.toml` for this project
is offset by +10:

| service | default | this project |
| --- | --- | --- |
| API | 54321 | **54331** |
| DB | 54322 | **54332** |
| shadow DB | 54320 | **54330** |
| Studio | 54323 | **54333** |
| Mailpit/Inbucket | 54324 | **54334** |
| pooler | 54329 | **54339** |
| analytics | 54327 | **54337** |

If `supabase start` still fails on a port conflict, another stack is using
that exact offset too — bump the block further in `supabase/config.toml`.

## Adding a migration

Schema changes are **migrations only** — never hand-edit the schema via
Studio's SQL editor or `psql` against the running stack and call it done.

```bash
supabase migration new <short_description>   # creates supabase/migrations/<timestamp>_<name>.sql
# edit the generated file
supabase db reset                             # replays every migration + seed from scratch
```

If you did poke at the schema directly while iterating, reconcile it back
into a migration with `supabase db diff` before committing, then still run
`supabase db reset` to prove it's reproducible from migrations alone.

## The reset gate (merge requirement)

> `supabase db reset` must rebuild the current schema from
> `supabase/migrations/*.sql` alone, on an empty database. If it doesn't, the
> branch does not merge. (`AGENTS.md`, D-06)

Run it before opening a PR that touches `supabase/migrations/`:

```bash
supabase db reset
```

This drops and recreates the local database, applies every migration in
order, then loads `supabase/seed.sql`. A failure here means a migration is
broken or depends on manual state that isn't captured in a migration file.

## Schema (v0.1)

Three tables, all append-safe or append-only, all `jsonb`-first for anything
that is really the scene graph's business:

- **`projects`** — one row per Previz Studio project. Owned by
  `owner_session_id` (the anonymous `ps_sid` session from D-01), not a
  Supabase Auth user — v0.1 has no login.
- **`scene_versions`** — **append-only** history of scene graph snapshots
  (F-PS-007). `graph` is the entire `SceneGraph` (see
  `docs/architecture/01-scene-graph.md` §5) stored as `jsonb`, not
  decomposed into relational tables — the scene-graph doc is that value's
  schema, and a 15s graph is small. `UPDATE`/`DELETE` are rejected by a
  trigger; `restore` works by inserting a new row that copies an older
  `graph`, never by mutating history.
- **`shares`** — unlisted share links (F-PS-009). `token` is the primary
  key, generated with `encode(gen_random_bytes(24), 'base64url')` (192 bits
  of entropy) — unguessable by construction, not just by convention.
  Revoking sets `revoked_at`; the row is never deleted, so `share_viewed`
  analytics for already-issued links can still resolve.

## RLS and the service-role model

RLS is **enabled on every table**, in the same migration that creates it.
There are **no permissive policies for `anon` or `authenticated`** anywhere
in this schema, and that is intentional, not an oversight:

- v0.1 has no Supabase Auth users and no client-side Supabase client. The
  only caller of this database is the Next.js server, and it always
  connects with the **service role key**, which bypasses RLS entirely.
- `anon` / `authenticated` are never used by this app. With RLS on and zero
  policies, those roles can read or write nothing — a safe default even if a
  client-side key is ever wired up by mistake later.
- Ownership by `owner_session_id` (the `ps_sid` cookie) is enforced in the
  **application repository layer** (`@previz/storage`), not in RLS policy.
  A "session" here is an app-level cookie concept, not a Postgres role, so
  there's no `auth.uid()`-shaped predicate RLS could express for it anyway.

See the comment block in
`supabase/migrations/20260806073119_create_projects.sql` for the canonical
version of this explanation (repeated by reference, not copy, in the other
migrations).

## Env vars the app will need

Names only — pull real local values from `supabase status` (or `supabase
status -o json` / `supabase status -o env`) after `supabase start`. **Never
commit real values**; local keys are local-only and are regenerated per
machine/reset.

| var | purpose |
| --- | --- |
| `SUPABASE_URL` | Local API URL (`API_URL` from `supabase status`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Service role key the Next.js server uses — bypasses RLS. Server-only, never exposed to the client. |
| `SUPABASE_ANON_KEY` | Present for completeness / future use; the app has no client-side Supabase calls in v0.1, since there are no client-facing RLS policies for it to exercise. |
| `SUPABASE_DB_URL` | Direct Postgres connection string, if anything needs to bypass PostgREST (e.g. one-off scripts). |

## Seed data

`supabase/seed.sql` is intentionally empty. Per `AGENTS.md`: tests own their
own fixtures (see `packages/scene-graph/fixtures/`), not the seed — don't add
rows here that a test suite ends up implicitly depending on.
