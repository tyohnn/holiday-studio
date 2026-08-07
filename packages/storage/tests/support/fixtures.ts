/**
 * Test fixture builders. Every DB-touching test builds its own project +
 * version data here rather than depending on `supabase/seed.sql` (task
 * brief: "Each test creates and cleans up its own fixtures").
 */

import { createVersion, type SceneGraph, type Version } from "@previz/scene-graph"
import { alleyEncounter } from "@previz/scene-graph/fixtures"

export function newId(prefix: string): string {
  return `${prefix}_${globalThis.crypto.randomUUID()}`
}

/** `scene_versions.id` is a Postgres `uuid` column — fixture-built `Version.id`s must be real UUIDs, not prefixed opaque strings (unlike `owner_session_id`, which is `text`). */
export function newVersionId(): string {
  return globalThis.crypto.randomUUID()
}

export function freshSessionId(): string {
  return newId("sess")
}

export type BuildGeneratedVersionInput = {
  projectId: string
  graph?: SceneGraph
  prompt?: string
  createdAt?: string
}

/** A valid, freshly-id'd `Version` with `origin.kind === "generate"`, built from the `alleyEncounter` fixture by default. */
export function buildGeneratedVersion(
  input: BuildGeneratedVersionInput
): Version {
  return createVersion({
    id: newVersionId(),
    projectId: input.projectId,
    history: [],
    graph: input.graph ?? structuredClone(alleyEncounter),
    origin: {
      kind: "generate",
      prompt: input.prompt ?? "비 오는 골목에서 두 사람이 우연히 마주친다.",
    },
    createdAt: input.createdAt ?? new Date().toISOString(),
  })
}

export type BuildRevisedVersionInput = {
  projectId: string
  history: readonly Version[]
  graph: SceneGraph
  prompt?: string
  createdAt?: string
}

/** A valid `Version` with `origin.kind === "revise"` and a real (if trivial) `PatchOp`, seq-continuing from `history`. */
export function buildRevisedVersion(input: BuildRevisedVersionInput): Version {
  return createVersion({
    id: newVersionId(),
    projectId: input.projectId,
    history: input.history,
    graph: input.graph,
    origin: {
      kind: "revise",
      prompt: input.prompt ?? "카메라를 더 가까이",
      ops: [{ op: "set_camera_framing", shotId: "shot_1", framing: "close" }],
    },
    createdAt: input.createdAt ?? new Date().toISOString(),
  })
}
