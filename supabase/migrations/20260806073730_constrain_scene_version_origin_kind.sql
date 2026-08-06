-- Previz Studio v0.1 — constrain scene_versions.origin discriminant
--
-- Ref: docs/architecture/01-scene-graph.md §5 (Version.origin), D-10 (TDD).
--
-- `graph` stays deliberately unconstrained: the scene-graph contract is its
-- schema and duplicating 12 invariants in SQL would create a second source of
-- truth (D-06). `origin` is different — it is a tiny closed discriminated
-- union that history reads depend on to tell entries apart, and a typo there
-- is silent corruption that a zod boundary would not catch on the way out.
-- One cheap CHECK on the discriminant is worth it; validating the rest of the
-- payload stays the application layer's job.

alter table public.scene_versions
  add constraint scene_versions_origin_kind_check
  check (origin ->> 'kind' in ('generate', 'revise', 'restore'));

comment on constraint scene_versions_origin_kind_check on public.scene_versions is
  'Only the discriminant is enforced here (generate|revise|restore). The rest of '
  'the origin payload is validated by @previz/scene-graph, not by the database.';
