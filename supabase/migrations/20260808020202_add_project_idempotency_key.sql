-- Previz Studio v0.1 — DB-level idempotency key for project creation
--
-- Ref: Notion REL-PS-001 (배포 전 처리 필요: "duplicate-submission guard는
-- in-memory라 다중 인스턴스에서 안 먹는다— DB-level idempotency key 필요").
-- Ref: docs/architecture/00-decisions.md D-11.
-- Ref: apps/web/app/actions.ts's `createProjectFromPrompt` (G-9a,
-- US-PS-001 "중복 제출 방지"), packages/storage/src/project-store.ts's
-- `createProject`.
--
-- The previous guard was a single-process `Map` keyed on
-- `(ownerSessionId, prompt)` in apps/web/app/actions.ts — it closed the
-- race within one server instance but not across instances, since each
-- process has its own Map. This migration moves the actual guarantee into
-- Postgres, the one thing every instance shares.
--
-- Design: a dedicated claims table, not a unique constraint directly on
-- `projects (owner_session_id, source_prompt)`. A permanent unique
-- constraint on those two columns would also block a *legitimate* later
-- resubmission of the same prompt forever (task constraint: the guard must
-- not permanently block that). Instead:
--
--   - `idempotency_key` is a deterministic hash of
--     `(ownerSessionId, sourcePrompt)` computed in the application layer
--     (packages/storage/src/internal/idempotency-key.ts) — no time
--     component baked into the key itself.
--   - This table's row for a given key only counts as "live" while it is
--     younger than a bounded dedupe window (currently 10s, see
--     `DEFAULT_IDEMPOTENCY_WINDOW_MS` in project-store.ts). `createProject`
--     checks the window in application code and deletes a stale claim
--     before minting a new one, so a resubmission of the same prompt after
--     the window elapses creates a brand-new project + claim, unimpeded.
--   - The window is a judgment call, stated rather than hidden: it
--     comfortably covers real concurrent-submission races (double-tap,
--     two tabs, retried requests, cross-instance races behind a load
--     balancer — all of which land within milliseconds of each other), but
--     it does NOT distinguish "the same request retried" from "the user
--     genuinely typed the exact same prompt again 3 seconds later" — the
--     latter is deduped into the former's project too. That's the accepted
--     tradeoff for an anonymous, un-authenticated v0.1: a same-second
--     identical resubmission is rare and, if it happens, landing on the
--     already-in-flight project is a reasonable outcome, not a lost
--     submission (the project still exists and is reachable).
--
-- The table stores `project_id` (not the project row itself) so it can
-- `on delete cascade` when the project is deleted, keeping stale claims
-- from ever outliving their project.

create table if not exists public.project_idempotency_keys (
  idempotency_key text primary key,
  project_id uuid not null references public.projects (id) on delete cascade,
  created_at timestamptz not null default now()
);

comment on table public.project_idempotency_keys is
  'DB-level idempotency guard for ProjectStore.createProject (G-9a). One row '
  'per (ownerSessionId, sourcePrompt) hash currently within the dedupe window '
  '(project-store.ts DEFAULT_IDEMPOTENCY_WINDOW_MS) — see this migration''s '
  'header for why a time-bounded claims table, not a permanent unique '
  'constraint on projects itself.';
comment on column public.project_idempotency_keys.idempotency_key is
  'sha256 hex of ownerSessionId + NUL + sourcePrompt (see '
  'packages/storage/src/internal/idempotency-key.ts). Time-independent by '
  'design — the window check happens in application code against created_at, '
  'not in this key.';

-- Lets a future maintenance job sweep stale rows by recency; the primary
-- key already serves the hot lookup path (`eq("idempotency_key", ...)`).
create index if not exists project_idempotency_keys_created_at_idx
  on public.project_idempotency_keys (created_at);

-- See supabase/migrations/20260806073119_create_projects.sql for the full
-- RLS / service-role security model explanation: deny-all to
-- anon/authenticated, the Next.js server accesses this table exclusively
-- via the service role key. There is no owner_session_id column here to
-- scope a policy to even if one were added later — this table is an
-- internal dedupe ledger, never read/written on a caller's behalf directly.
alter table public.project_idempotency_keys enable row level security;

-- service_role needs an explicit grant to actually read/write this table —
-- PostgreSQL checks GRANT before RLS, and (per
-- supabase/migrations/20260806095858_fix_service_role_grants_token_default_and_cascade.sql's
-- section 1) Supabase's default privileges do not reach tables created by a
-- migration, so a freshly-created table starts with zero DML grants for
-- service_role even though RLS-bypass makes it *look* like enough.
-- No UPDATE: `project-store.ts` only ever inserts, selects, and deletes
-- claim rows — never updates one in place.
grant select, insert, delete on public.project_idempotency_keys to service_role;
