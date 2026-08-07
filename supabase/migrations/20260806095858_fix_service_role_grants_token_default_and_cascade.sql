-- Previz Studio v0.1 — fix three defects found by running the storage layer
-- against a freshly reset database. All three reproduce from migrations alone,
-- so the AGENTS.md merge gate ("supabase db reset 로 빈 DB에서 재현") was
-- passing on shape while the schema was unusable in substance.
--
-- Ref: docs/architecture/00-decisions.md D-01/D-06, docs/specs/features.md
-- F-PS-007 (append-only history), F-PS-009 (share tokens), F-PS-010 (project
-- delete is in scope).

--------------------------------------------------------------------------------
-- 1. service_role had no DML grants.
--
-- The security model in 20260806073119_create_projects.sql is "RLS on, no
-- policies for anon/authenticated, the server reaches the tables through the
-- service role, which bypasses RLS". That is only half of the story:
-- PostgreSQL checks GRANT *before* RLS, so bypassing RLS buys nothing without
-- a base privilege. On a clean `supabase db reset` these tables were created
-- by the migration and therefore carried no role grants at all, leaving
-- service_role with REFERENCES/TRIGGER/TRUNCATE only — the app could not read
-- or write a single row.
--
-- Granting explicitly here (rather than relying on Supabase's default
-- privileges, which did not apply to migration-created tables) keeps the whole
-- model inside migrations where it can be reviewed.
--
-- anon/authenticated are deliberately left with no DML: deny-all to clients
-- is enforced twice over, by the missing grant AND by RLS-with-no-policies.
--------------------------------------------------------------------------------

grant select, insert, update, delete on public.projects to service_role;
grant select, insert, delete on public.scene_versions to service_role;
grant select, insert, update, delete on public.shares to service_role;

-- No UPDATE grant on scene_versions: history is append-only (F-PS-007). The
-- trigger below rejects it anyway; withholding the privilege states the intent
-- one layer earlier. DELETE is granted only so ON DELETE CASCADE can run — see 3.

--------------------------------------------------------------------------------
-- 2. shares.token default used an encoding this server does not have.
--
-- `encode(..., 'base64url')` was added in PostgreSQL 18; the local stack (and
-- Supabase's current hosted default) runs 17.x, where it raises
-- `unrecognized encoding: "base64url"` — so every insert that relied on the
-- default failed. Build the URL-safe alphabet by hand instead.
--
-- @previz/storage mints the token itself and does not depend on this default;
-- it is kept as defense in depth for anything inserting a share directly.
--------------------------------------------------------------------------------

alter table public.shares
  alter column token
  set default translate(encode(gen_random_bytes(24), 'base64'), '+/=', '-_');

--------------------------------------------------------------------------------
-- 3. The append-only trigger also blocked ON DELETE CASCADE.
--
-- F-PS-010 puts project deletion in scope, and projects cascade into
-- scene_versions. But the BEFORE DELETE trigger rejected every delete
-- unconditionally, so any project that ever had a version became undeletable —
-- append-only accidentally meant "immortal project".
--
-- Distinguish the two cases by the parent's existence. ON DELETE CASCADE is
-- implemented as a referential-integrity trigger that runs *after* the parent
-- row is gone, so inside a cascade the parent no longer exists; a direct
-- `delete from scene_versions` still sees it. History stays append-only for
-- every caller while deleting a whole project remains possible.
--
-- UPDATE stays unconditionally rejected — nothing legitimately updates history.
--------------------------------------------------------------------------------

create or replace function public.reject_scene_version_mutation()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE'
     and not exists (select 1 from public.projects p where p.id = old.project_id)
  then
    -- Parent project is already gone: this is the cascade, not a caller
    -- trying to rewrite history. Let it through.
    return old;
  end if;

  raise exception 'scene_versions is append-only: % is not allowed (row id=%)', tg_op, old.id
    using errcode = 'insufficient_privilege';
end;
$$;

-- shares.version_id had no delete action, so deleting a project could race:
-- both scene_versions and shares cascade from projects, and if the versions
-- went first the shares FK would block them. Cascade it too.
alter table public.shares
  drop constraint shares_version_id_fkey,
  add constraint shares_version_id_fkey
    foreign key (version_id) references public.scene_versions (id) on delete cascade;
