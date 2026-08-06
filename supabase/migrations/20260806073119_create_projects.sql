-- Previz Studio v0.1 — projects table
--
-- Ref: docs/architecture/00-decisions.md D-01 (anonymous session, no login before
-- first preview), D-06 (Supabase local docker, migrations-only schema).
-- Ref: docs/specs/features.md F-PS-001 (Prompt Composer), F-PS-010 (Project Library).
--
-- A project is owned by an anonymous session (`ps_sid` cookie, D-01), NOT a
-- Supabase auth.users row — v0.1 has no login. Ownership is enforced in the
-- application repository layer (@previz/storage), not in RLS. See the RLS
-- comment below for the full security model.

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  owner_session_id text not null,
  title text not null,
  source_prompt text not null,
  status text not null default 'draft' constraint projects_status_check check (status in ('draft', 'ready', 'failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.projects is
  'A Previz Studio project, owned by an anonymous session id (D-01). '
  'Not tied to Supabase auth.users.';
comment on column public.projects.owner_session_id is
  'Anonymous session id from the ps_sid cookie (D-01). Ownership checks happen '
  'in the app repository layer, not in RLS — see enable row level security below.';

-- F-PS-010 "My Works": list a session's projects, most recently updated first.
create index if not exists projects_owner_session_id_updated_at_idx
  on public.projects (owner_session_id, updated_at desc);

-- Keep updated_at current on every row change. Shared across tables that carry
-- an updated_at column (currently just projects; scene_versions is append-only
-- and has no updated_at).
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger projects_set_updated_at
  before update on public.projects
  for each row
  execute function public.set_updated_at();

-- RLS / service-role security model (applies to every table in this schema,
-- documented here once as the canonical explanation):
--
-- v0.1 has no Supabase Auth users and no client-side Supabase client. The
-- Next.js server is the only caller of Postgres, and it always connects with
-- the service_role key, which bypasses RLS entirely. `anon` and
-- `authenticated` are never used by this app.
--
-- We still enable RLS on every table (required discipline, AGENTS.md) and
-- deliberately add NO permissive policies for `anon`/`authenticated`. With
-- RLS enabled and zero policies, those roles can select/insert/update/delete
-- nothing — a safe default in case a client-side key is ever introduced by
-- mistake. Ownership by owner_session_id is enforced in the application
-- repository layer (@previz/storage), not in policy, because the owning
-- "session" is an app-level concept (a cookie), not a Postgres role Supabase
-- can express in a USING clause.
--
-- Do not read the absence of policies below as an oversight — it is the
-- intended deny-all posture for client roles.
alter table public.projects enable row level security;
