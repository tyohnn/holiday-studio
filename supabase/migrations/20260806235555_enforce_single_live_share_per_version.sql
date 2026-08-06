-- Previz Studio v0.1 — one live share per version
--
-- Ref: docs/specs/features.md F-PS-009, docs/specs/user-stories.md US-PS-009.
--
-- `getShareForVersion` lets the share dialog check for an existing live link
-- before minting one, but a check-then-insert is a TOCTOU: two tabs (or a
-- double-click) can both see "no share" and both create one. Two live tokens
-- for the same version make revoke ambiguous — the user revokes the link they
-- can see while the other one keeps working, which is exactly the failure a
-- share feature must not have.
--
-- The application-level check stays (it gives a good UX and avoids a wasted
-- round trip); this index makes it a convenience rather than the only guard.
--
-- Partial, so revoked rows are unconstrained: a version can accumulate any
-- number of past revoked shares, but at most one live one at a time.

create unique index if not exists shares_one_live_per_version_idx
  on public.shares (version_id)
  where revoked_at is null;

comment on index public.shares_one_live_per_version_idx is
  'At most one live (non-revoked) share per version, so revoke is unambiguous. '
  'Revoked rows are exempt — share history is retained (F-PS-009).';
