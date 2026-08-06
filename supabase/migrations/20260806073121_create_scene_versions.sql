-- Previz Studio v0.1 — scene_versions table (append-only)
--
-- Ref: docs/architecture/01-scene-graph.md §5 (Version type — the graph is
-- stored whole, not diffed; restore inserts a new row rather than mutating
-- history) and D-03 (scene graph is the SSOT).
-- Ref: docs/specs/features.md F-PS-007 (Version History & Restore).
--
-- `graph` stores the entire SceneGraph (packages/scene-graph contract) as
-- jsonb. It is intentionally NOT decomposed into relational tables — the
-- scene-graph doc is the schema for that value, decomposing it would create
-- a second schema to keep in sync, and a 15s graph is small (D-06).

create table if not exists public.scene_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  seq integer not null,
  graph jsonb not null,
  origin jsonb not null,
  clamp_reports jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  constraint scene_versions_project_id_seq_key unique (project_id, seq),
  constraint scene_versions_seq_positive_check check (seq >= 1)
);

comment on table public.scene_versions is
  'Append-only scene graph snapshots (F-PS-007, 01-scene-graph.md §5). '
  'seq starts at 1 per project. Restore inserts a new row copying an older '
  'graph — history rows are never updated or deleted, enforced below.';
comment on column public.scene_versions.graph is
  'Full SceneGraph snapshot (packages/scene-graph). Not decomposed relationally.';
comment on column public.scene_versions.origin is
  'Discriminated union: {kind:"generate",prompt} | {kind:"revise",prompt,ops} | '
  '{kind:"restore",fromVersionId} — see 01-scene-graph.md §5.';

-- Version history listing / "latest version" lookups (F-PS-007, F-PS-010).
create index if not exists scene_versions_project_id_seq_idx
  on public.scene_versions (project_id, seq desc);

-- Enforce append-only at the DB level: restore works by inserting a new row
-- with a fresh seq, never by mutating or removing history (F-PS-007 data
-- rule: "기존 version 불변").
create or replace function public.reject_scene_version_mutation()
returns trigger
language plpgsql
as $$
begin
  raise exception 'scene_versions is append-only: % is not allowed (row id=%)', tg_op, old.id
    using errcode = 'insufficient_privilege';
end;
$$;

create trigger scene_versions_no_update
  before update on public.scene_versions
  for each row
  execute function public.reject_scene_version_mutation();

create trigger scene_versions_no_delete
  before delete on public.scene_versions
  for each row
  execute function public.reject_scene_version_mutation();

-- See supabase/migrations/20260806073119_create_projects.sql for the full
-- RLS / service-role security model explanation: deny-all to anon/authenticated,
-- the Next.js server accesses this table exclusively via the service role.
alter table public.scene_versions enable row level security;
