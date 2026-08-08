/**
 * Deterministic idempotency key for `ProjectStore.createProject` (G-9a DB
 * guard, see `supabase/migrations/20260808020202_add_project_idempotency_key.sql`).
 *
 * Time-independent by design -- the same `(ownerSessionId, sourcePrompt)`
 * pair always hashes to the same key, no matter when it's computed. The
 * *bounded* part of "bounded dedupe window" lives entirely in
 * `project-store.ts` (it checks the claim row's `created_at` against
 * `DEFAULT_IDEMPOTENCY_WINDOW_MS`), not here -- baking a time bucket into
 * the key itself would make the guarantee depend on both callers' clocks
 * landing in the same bucket, which is exactly the kind of boundary
 * flakiness a real concurrency guard shouldn't have.
 *
 * The separator between the two fields is the NUL control character
 * (code point zero), built at runtime with `String.fromCharCode(0)`
 * rather than typed directly into this file's source text -- this repo
 * has hit a real bug before (commit a0c2748) where a literal NUL byte
 * landed in a source file and made git/`file` classify the module as
 * binary, breaking diffs and review. Same rationale as the in-memory
 * guard this replaces (formerly `apps/web/app/actions.ts`'s
 * `dedupeKey`): neither an `ownerSessionId` nor a `sourcePrompt` can
 * contain that control character, so two different pairs can never
 * collide into the same pre-hash input.
 */

import { createHash } from "node:crypto"

const KEY_SEPARATOR = String.fromCharCode(0)

export function computeCreateProjectIdempotencyKey(
  ownerSessionId: string,
  sourcePrompt: string
): string {
  return createHash("sha256")
    .update(`${ownerSessionId}${KEY_SEPARATOR}${sourcePrompt}`)
    .digest("hex")
}
