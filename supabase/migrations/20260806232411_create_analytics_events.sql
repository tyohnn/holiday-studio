-- Previz Studio v0.1 — analytics_events table (F-PS-011)
--
-- Ref: docs/audit/00-summary.md §G-1 ("Analytics가 존재하지 않는다 — 알파를
-- 판정할 수 없다"), docs/specs/features.md F-PS-011 (Core Product
-- Analytics), docs/architecture/00-decisions.md D-06 (Supabase local
-- docker, migrations-only schema). Backs `@previz/analytics`
-- (packages/analytics): every `AnalyticsEvent` that package's `track()`
-- accepts is appended here as one row.
--
-- `id` is the caller-generated `event_id` (a client-minted uuid, not
-- `gen_random_uuid()` default here) — this is deliberately the same value
-- across a retried emission, which is what lets `@previz/analytics`'s
-- Supabase sink write with `upsert(..., { onConflict: "id", ignoreDuplicates: true })`
-- instead of a plain insert: a retried `track()` call for an ambiguous
-- network failure becomes a silent no-op here rather than a unique_violation
-- or (worse) a duplicate row that inflates every funnel count downstream.
-- This is the DB-level half of F-PS-011's acceptance criterion "중복
-- 이벤트를 식별할 수 있다" — the pure-function half is
-- `@previz/analytics`'s `findDuplicateEventIds` (packages/analytics/src/metrics.ts),
-- for a caller that already has an in-memory event array and wants to
-- check before it ever reaches this table.

create table if not exists public.analytics_events (
  id uuid primary key,
  name text not null,
  ps_sid text not null,
  project_id uuid not null references public.projects (id) on delete cascade,
  environment text not null
    constraint analytics_events_environment_check
    check (environment in ('development', 'test', 'production')),
  occurred_at timestamptz not null,
  properties jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

comment on table public.analytics_events is
  'F-PS-011 event log backing @previz/analytics. One row per AnalyticsEvent; '
  '"id" is the client-generated event_id (dedup key), not a DB-assigned uuid. '
  'environment separates dev/test emissions from production traffic (F-PS-011 '
  'AC "개발·테스트 이벤트를 운영 지표에서 분리한다") — every metrics query against '
  'this table should filter environment = ''production'' unless it is deliberately '
  'inspecting non-prod traffic.';
comment on column public.analytics_events.id is
  'Client-generated event_id (see packages/analytics/src/events.ts EnvelopeSchema). '
  'The upsert-on-conflict dedup key — never assume this is insertion order.';
comment on column public.analytics_events.ps_sid is
  'Anonymous session id (the ps_sid cookie, D-01). The only identifier on an '
  'analytics event — never PII (F-PS-011 데이터 규칙 "제외": no ad tracking, no '
  'public profile analytics, no prompt text).';
comment on column public.analytics_events.properties is
  'Event-specific fields, validated by @previz/analytics''s zod schema before '
  'this table ever sees them — see packages/analytics/src/events.ts. This '
  'column is jsonb (not typed per-event) because Postgres has one shared table '
  'for 14 different event shapes; the type safety net is the zod parse at write '
  'time, the same division of labor @previz/storage uses for scene_versions.graph.';

-- Funnel-by-session: reconstruct one ps_sid's ordered event stream
-- (compose_submitted -> ... -> export/share), the core F-PS-011 AC "핵심
-- funnel을 cohort로 계산할 수 있다".
create index if not exists analytics_events_ps_sid_occurred_at_idx
  on public.analytics_events (ps_sid, occurred_at);

-- Events by name and time: REL-PS-001's P50/P95 latency gate and the three
-- Go-criteria percentages all start from "every first_preview_ready in a
-- time window" / "every revision_succeeded in a time window", etc.
create index if not exists analytics_events_name_occurred_at_idx
  on public.analytics_events (name, occurred_at);

-- Cohort membership by project: promptToPreviewSuccessRate,
-- multiRevisionShare, and exportOrShareConversionRate (packages/analytics/src/metrics.ts)
-- all group events by project_id first, then check which event names each
-- project has. Without this index those queries fall back to scanning
-- analytics_events_name_occurred_at_idx per name and joining in the
-- application layer instead of filtering directly.
create index if not exists analytics_events_project_id_name_idx
  on public.analytics_events (project_id, name);

-- See supabase/migrations/20260806073119_create_projects.sql for the full
-- RLS / service-role security model explanation: deny-all to
-- anon/authenticated, the Next.js server accesses this table exclusively
-- via the service role.
alter table public.analytics_events enable row level security;

-- service_role needs SELECT (a future metrics job reads this table) and
-- INSERT (every track() call writes one row). No UPDATE, no DELETE:
-- analytics_events is an append-only event log by design, the same
-- reasoning scene_versions uses for history (F-PS-007) — nothing in this
-- schema or @previz/analytics ever mutates or removes a row today.
-- Retention/deletion policy is explicitly undecided (F-PS-011 미결정
-- 사항: "분석 도구와 데이터 보존 기간") — when that's decided, grant DELETE
-- (and only DELETE, still no UPDATE) in a follow-up migration rather than
-- widening this one speculatively.
grant select, insert on public.analytics_events to service_role;
