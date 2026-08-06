-- Previz Studio v0.1 — shares table
--
-- Ref: docs/specs/features.md F-PS-009 (Unlisted Share). A share pins one
-- version_id, not "the project's latest version" — export/share always
-- point at an immutable scene_versions row (01-scene-graph.md §5).

create table if not exists public.shares (
  token text primary key default encode(gen_random_bytes(24), 'base64url'),
  project_id uuid not null references public.projects (id) on delete cascade,
  version_id uuid not null references public.scene_versions (id),
  created_at timestamptz not null default now(),
  revoked_at timestamptz null
);

comment on table public.shares is
  'Unlisted share links (F-PS-009). token is an unguessable random id, not a '
  'sequential key. A share pins one scene_versions row; revoking sets revoked_at '
  'rather than deleting the row, so share_viewed analytics can still resolve it.';
comment on column public.shares.token is
  'Unguessable share token, default-generated with gen_random_bytes(24) base64url '
  '(192 bits of entropy). Never log this value in plaintext (F-PS-009 data rule).';

-- Resolve a live (non-revoked) token quickly; this is the hot path for every
-- share viewer request. Revoked/old tokens don't need to be fast to reject.
create index if not exists shares_live_token_idx
  on public.shares (token)
  where revoked_at is null;

-- Lets an owner list their shares per-project (F-PS-009 "소유자: 생성·조회·비활성화").
create index if not exists shares_project_id_idx
  on public.shares (project_id);

-- See supabase/migrations/20260806073119_create_projects.sql for the full
-- RLS / service-role security model explanation: deny-all to anon/authenticated,
-- the Next.js server accesses this table exclusively via the service role.
alter table public.shares enable row level security;
