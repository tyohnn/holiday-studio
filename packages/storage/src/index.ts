/**
 * `@previz/storage` — the repository layer for Previz Studio (D-06).
 * Server-only (see `server-only-guard.ts`); constructed with the Supabase
 * service role key, which bypasses RLS, so ownership is enforced in this
 * package rather than in policy.
 */

export { loadStorageConfigFromEnv, type StorageConfig } from "./config.js"
export { createSupabaseServiceClient } from "./client.js"
export {
  createProjectStore,
  createProjectStoreFromEnv,
} from "./project-store.js"

export { isValidSessionId, mintSessionId } from "./session.js"

export { ok, err } from "./errors.js"
export type { StorageError, StorageErrorEntity, StorageResult } from "./errors.js"

export type { Project, ProjectStatus, PublicProject, ShareToken } from "./rows.js"

export type {
  CreateProjectInput,
  ProjectStore,
  ResolvedShare,
  RestoreVersionInput,
} from "./types.js"
