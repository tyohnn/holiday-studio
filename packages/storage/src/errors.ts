/**
 * Typed error union for `@previz/storage`. Every fallible `ProjectStore`
 * method returns a `StorageResult<T>` instead of throwing a string (or
 * anything else) — callers branch on `result.ok` and get a closed set of
 * `error.kind` values instead of having to guess what a thrown value might
 * be.
 */

export type StorageErrorEntity = "project" | "scene_version" | "share"

export type StorageError =
  | {
      /** No row exists (or none owned by the caller's session — see D-06 ownership note in project-store.ts). */
      kind: "not_found"
      entity: StorageErrorEntity
      id: string
      message: string
    }
  | {
      /** A row was found but failed to parse through its zod schema (or `@previz/scene-graph`'s `validate()`) — corrupt data, never handed to a caller untyped. */
      kind: "invalid_row"
      entity: StorageErrorEntity
      id: string
      message: string
    }
  | {
      /** A write violated a DB-level invariant this layer didn't already rule out (e.g. a `seq` race). */
      kind: "conflict"
      entity: StorageErrorEntity
      message: string
    }
  | {
      /** Any other Postgres/Supabase failure (network, permissions, syntax). */
      kind: "db_error"
      op: string
      message: string
    }

export type StorageResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: StorageError }

export function ok<T>(value: T): StorageResult<T> {
  return { ok: true, value }
}

export function err<T = never>(error: StorageError): StorageResult<T> {
  return { ok: false, error }
}
