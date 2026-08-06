/**
 * Row <-> domain-value parsing. Every value that crosses the Postgres
 * boundary is validated here before a `ProjectStore` method hands it to a
 * caller — a corrupt row surfaces as a `StorageError` (`kind: "invalid_row"`),
 * never as an untyped object.
 *
 * `graph` is validated through `@previz/scene-graph`'s own `validate()` —
 * that package is the SSOT for the scene graph contract (D-03), so this
 * file must not re-encode any of its invariants.
 *
 * `origin` and `clamp_reports` are a gap: `@previz/scene-graph` exports a
 * zod schema for `SceneGraph` (`SceneGraphSchema`) but *not* for
 * `VersionOrigin`, `PatchOp`, or `ClampReport` — those are TS-only types
 * (see `packages/scene-graph/src/version.ts`, `patch.ts`, `clamp.ts`).
 * This file defines its own best-effort structural schemas for them
 * (discriminant + required fields), but cannot verify that e.g. every
 * element of `origin.ops` is a real `PatchOp` the way `SceneGraphSchema`
 * verifies a `SceneGraph`. Flagged in the implementation report as a
 * mismatch between the migrations/spec and what `@previz/scene-graph`
 * currently exports.
 */

import { validate as validateSceneGraph } from "@previz/scene-graph"
import type { ClampReport, Version, VersionOrigin } from "@previz/scene-graph"
import { z } from "zod"

import { err, ok, type StorageResult } from "./errors.js"

// ---------------------------------------------------------------------------
// projects
// ---------------------------------------------------------------------------

export const ProjectStatusSchema = z.enum(["draft", "ready", "failed"])
export type ProjectStatus = z.infer<typeof ProjectStatusSchema>

const ProjectRowSchema = z.object({
  id: z.string().min(1),
  owner_session_id: z.string().min(1),
  title: z.string().min(1),
  source_prompt: z.string().min(1),
  status: ProjectStatusSchema,
  created_at: z.string().min(1),
  updated_at: z.string().min(1),
})

export type Project = {
  id: string
  ownerSessionId: string
  title: string
  sourcePrompt: string
  status: ProjectStatus
  createdAt: string
  updatedAt: string
}

function rawRowId(raw: unknown): string {
  if (
    typeof raw === "object" &&
    raw !== null &&
    "id" in raw &&
    typeof (raw as { id: unknown }).id === "string"
  ) {
    return (raw as { id: string }).id
  }
  return "unknown"
}

export function parseProjectRow(raw: unknown): StorageResult<Project> {
  const parsed = ProjectRowSchema.safeParse(raw)
  if (!parsed.success) {
    return err({
      kind: "invalid_row",
      entity: "project",
      id: rawRowId(raw),
      message: `projects row failed validation: ${parsed.error.message}`,
    })
  }
  const row = parsed.data
  return ok({
    id: row.id,
    ownerSessionId: row.owner_session_id,
    title: row.title,
    sourcePrompt: row.source_prompt,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  })
}

/**
 * The projection of a project exposed to an unauthenticated share visitor
 * (F-PS-009 데이터 규칙: "원본 private metadata와 편집 API 미노출"). Deliberately
 * excludes `ownerSessionId`, `sourcePrompt`, `status`, and timestamps —
 * `resolveShare` must never leak them.
 */
export type PublicProject = {
  id: string
  title: string
}

const PublicProjectRowSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
})

export function parsePublicProjectRow(
  raw: unknown
): StorageResult<PublicProject> {
  const parsed = PublicProjectRowSchema.safeParse(raw)
  if (!parsed.success) {
    return err({
      kind: "invalid_row",
      entity: "project",
      id: rawRowId(raw),
      message: `projects row (public projection) failed validation: ${parsed.error.message}`,
    })
  }
  return ok(parsed.data)
}

// ---------------------------------------------------------------------------
// scene_versions
// ---------------------------------------------------------------------------

/**
 * Structural-only: every `PatchOp` variant (see `packages/scene-graph/src/patch.ts`)
 * carries an `op` discriminant plus variant-specific fields, but there is no
 * exported zod schema to check the rest against — see the file header.
 */
const PatchOpRowSchema = z.looseObject({ op: z.string().min(1) })

const VersionOriginRowSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("generate"), prompt: z.string().min(1) }),
  z.object({
    kind: z.literal("revise"),
    prompt: z.string().min(1),
    ops: z.array(PatchOpRowSchema),
  }),
  z.object({ kind: z.literal("restore"), fromVersionId: z.string().min(1) }),
])

const ClampReportRowSchema = z.object({
  rule: z.enum([
    "shots_merged",
    "actors_dropped",
    "props_dropped",
    "duration_scaled",
  ]),
  before: z.unknown(),
  after: z.unknown(),
  humanMessage: z.string(),
})

const SceneVersionRowSchema = z.object({
  id: z.string().min(1),
  project_id: z.string().min(1),
  seq: z.number().int().min(1),
  graph: z.unknown(),
  origin: z.unknown(),
  clamp_reports: z.unknown(),
  created_at: z.string().min(1),
})

export function parseVersionRow(raw: unknown): StorageResult<Version> {
  const parsedRow = SceneVersionRowSchema.safeParse(raw)
  if (!parsedRow.success) {
    return err({
      kind: "invalid_row",
      entity: "scene_version",
      id: rawRowId(raw),
      message: `scene_versions row failed shape validation: ${parsedRow.error.message}`,
    })
  }
  const row = parsedRow.data

  const graphResult = validateSceneGraph(row.graph)
  if (!graphResult.valid) {
    const summary = graphResult.issues
      .map((issue) => `${issue.invariant}:${issue.path.join(".")}:${issue.message}`)
      .join("; ")
    return err({
      kind: "invalid_row",
      entity: "scene_version",
      id: row.id,
      message: `scene_versions.graph failed @previz/scene-graph validate(): ${summary}`,
    })
  }

  const originParsed = VersionOriginRowSchema.safeParse(row.origin)
  if (!originParsed.success) {
    return err({
      kind: "invalid_row",
      entity: "scene_version",
      id: row.id,
      message: `scene_versions.origin failed shape validation: ${originParsed.error.message}`,
    })
  }

  const clampParsed = z.array(ClampReportRowSchema).safeParse(row.clamp_reports)
  if (!clampParsed.success) {
    return err({
      kind: "invalid_row",
      entity: "scene_version",
      id: row.id,
      message: `scene_versions.clamp_reports failed shape validation: ${clampParsed.error.message}`,
    })
  }

  // See file header: origin.ops elements and ClampReport are only checked
  // structurally above, not against the real PatchOp/ClampReport unions
  // (no zod schema exported for either from @previz/scene-graph).
  const origin = originParsed.data as VersionOrigin
  const clampReports = clampParsed.data as ClampReport[]

  return ok({
    id: row.id,
    projectId: row.project_id,
    seq: row.seq,
    graph: graphResult.graph,
    origin,
    clampReports,
    createdAt: row.created_at,
  })
}

// ---------------------------------------------------------------------------
// shares
// ---------------------------------------------------------------------------

const ShareRowSchema = z.object({
  token: z.string().min(1),
  project_id: z.string().min(1),
  version_id: z.string().min(1),
  created_at: z.string().min(1),
  revoked_at: z.string().nullable(),
})

export type ShareToken = {
  token: string
  projectId: string
  versionId: string
  createdAt: string
  revokedAt: string | null
}

function rawRowToken(raw: unknown): string {
  if (
    typeof raw === "object" &&
    raw !== null &&
    "token" in raw &&
    typeof (raw as { token: unknown }).token === "string"
  ) {
    return (raw as { token: string }).token
  }
  return "unknown"
}

export function parseShareRow(raw: unknown): StorageResult<ShareToken> {
  const parsed = ShareRowSchema.safeParse(raw)
  if (!parsed.success) {
    return err({
      kind: "invalid_row",
      entity: "share",
      id: rawRowToken(raw),
      message: `shares row failed validation: ${parsed.error.message}`,
    })
  }
  const row = parsed.data
  return ok({
    token: row.token,
    projectId: row.project_id,
    versionId: row.version_id,
    createdAt: row.created_at,
    revokedAt: row.revoked_at,
  })
}
