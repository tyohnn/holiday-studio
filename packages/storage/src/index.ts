/**
 * `@previz/storage` — the repository layer for Previz Studio (D-06).
 * Server-only (see `server-only-guard.ts`); constructed with the Supabase
 * service role key, which bypasses RLS, so ownership is enforced in this
 * package rather than in policy.
 */

export { loadStorageConfigFromEnv, type StorageConfig } from "./config"
export { createSupabaseServiceClient } from "./client"
export {
  createProjectStore,
  createProjectStoreFromEnv,
} from "./project-store"

export { isValidSessionId, mintSessionId } from "./session"

export { ok, err } from "./errors"
export type { StorageError, StorageErrorEntity, StorageResult } from "./errors"

export type { Project, ProjectStatus, PublicProject, ShareToken } from "./rows"

export type {
  CreateProjectInput,
  ProjectStore,
  ResolvedShare,
  RestoreVersionInput,
} from "./types"
