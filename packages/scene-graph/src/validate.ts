/**
 * Two-stage validation for `SceneGraph` (§0 of the scene graph doc).
 *
 * Stage 1 — `SceneGraphSchema.safeParse`: catches shape errors and the
 * invariants that §2's type block already expresses as literal/enum types
 * or as `.min()`/`.max()` bounds (I-1, I-2, I-3, I-4, I-5, I-9). Failures
 * here are zod issues, translated into our `{ code, invariant, path,
 * message }` shape by `translateZodIssue`.
 *
 * Stage 2 — only runs once stage 1 succeeds, on a well-typed `SceneGraph`.
 * Checks the relational invariants that can't be expressed as a schema on a
 * single field: shot contiguity/coverage (I-6), beats within their shot's
 * bounds (I-7), no same-actor beat overlap (I-8), dangling references
 * (I-10), colorTag uniqueness (I-11, actor-id-immutability half is *not*
 * checkable from a single snapshot — see the note on `checkI11`), and
 * coordinate bounds on the subset of Vec3 fields that represent positions
 * (I-12).
 *
 * `validate` never throws. It always returns a `ValidationResult`.
 */

import { z } from "zod"
import {
  type Beat,
  type Ref,
  type SceneGraph,
  type Vec3,
  SceneGraphSchema,
} from "./schema.js"

export type ReasonCode =
  | "structured_output_failed"
  | "validation_failed"
  | "unsupported_action"
  | "dangling_reference"
  | "ambiguous_revision"
  | "out_of_scope"

/**
 * One of the 12 numbered invariants from §0, or `"schema"` for structural
 * rules the doc implies (§2) or that this implementation adds for
 * consistency, but that aren't among the 12 — see `schema.ts` comments on
 * `CameraSchema` and `BeatSchema` for the two cases that produce this.
 */
export type InvariantId =
  | "I-1"
  | "I-2"
  | "I-3"
  | "I-4"
  | "I-5"
  | "I-6"
  | "I-7"
  | "I-8"
  | "I-9"
  | "I-10"
  | "I-11"
  | "I-12"
  | "schema"

export type ValidationIssue = {
  code: ReasonCode
  invariant: InvariantId
  path: (string | number)[]
  message: string
}

export type ValidationResult =
  | { valid: true; graph: SceneGraph }
  | { valid: false; issues: ValidationIssue[] }

const EPSILON = 1e-6

function toIssuePath(path: readonly PropertyKey[]): (string | number)[] {
  return path.map((segment) =>
    typeof segment === "symbol" ? segment.toString() : segment
  )
}

/** Maps a single zod (stage 1) issue onto our invariant/reason-code taxonomy. */
function translateZodIssue(issue: z.core.$ZodIssue): ValidationIssue {
  const path = toIssuePath(issue.path)
  const last = path[path.length - 1]

  // Issues raised by our own `superRefine` calls (camera.end requirement,
  // beat.action/params.action consistency) — structural rules beyond the
  // 12 numbered invariants.
  if (issue.code === "custom") {
    return {
      code: "validation_failed",
      invariant: "schema",
      path,
      message: issue.message,
    }
  }

  // Any "action" field mismatch (Beat.action enum, or the BeatParams
  // discriminated union failing to match a known action) is I-9.
  if (
    last === "action" &&
    (issue.code === "invalid_value" || issue.code === "invalid_union")
  ) {
    return {
      code: "unsupported_action",
      invariant: "I-9",
      path,
      message: issue.message,
    }
  }

  if (path[0] === "meta" && (path[1] === "aspect" || path[1] === "fps")) {
    return {
      code: "validation_failed",
      invariant: "I-1",
      path,
      message: issue.message,
    }
  }

  if (path[0] === "meta" && path[1] === "totalDurationSec") {
    return {
      code: "validation_failed",
      invariant: "I-2",
      path,
      message: issue.message,
    }
  }

  if (path[0] === "shots" && path.length === 1) {
    return {
      code: "validation_failed",
      invariant: "I-3",
      path,
      message: issue.message,
    }
  }

  if (path[0] === "actors" && path.length === 1) {
    return {
      code: "validation_failed",
      invariant: "I-4",
      path,
      message: issue.message,
    }
  }

  if (path[0] === "props" && path.length === 1) {
    return {
      code: "validation_failed",
      invariant: "I-5",
      path,
      message: issue.message,
    }
  }

  return {
    code: "structured_output_failed",
    invariant: "schema",
    path,
    message: issue.message,
  }
}

// ---------------------------------------------------------------------------
// Stage 2 helpers
// ---------------------------------------------------------------------------

/** I-6: shots are contiguous, non-overlapping, and cover [0, totalDurationSec]. */
function checkI6(graph: SceneGraph): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const { shots, meta } = graph

  let expectedStart = 0
  shots.forEach((shot, i) => {
    if (shot.index !== i) {
      issues.push({
        code: "validation_failed",
        invariant: "I-6",
        path: ["shots", i, "index"],
        message: `shot.index (${shot.index}) must equal its position in shots (${i}).`,
      })
    }
    if (Math.abs(shot.startSec - expectedStart) > EPSILON) {
      issues.push({
        code: "validation_failed",
        invariant: "I-6",
        path: ["shots", i, "startSec"],
        message: `shots must be contiguous and non-overlapping: expected startSec ${expectedStart}, got ${shot.startSec}.`,
      })
    }
    expectedStart = shot.startSec + shot.durationSec
  })

  if (Math.abs(expectedStart - meta.totalDurationSec) > EPSILON) {
    issues.push({
      code: "validation_failed",
      invariant: "I-6",
      path: ["meta", "totalDurationSec"],
      message: `sum of shot durations (${expectedStart}) must equal meta.totalDurationSec (${meta.totalDurationSec}).`,
    })
  }

  return issues
}

/** I-7: every beat's [startSec, startSec+durationSec] lies within its shot's span. */
function checkI7(graph: SceneGraph): ValidationIssue[] {
  const issues: ValidationIssue[] = []

  graph.shots.forEach((shot, shotIndex) => {
    const shotStart = shot.startSec
    const shotEnd = shot.startSec + shot.durationSec

    shot.beats.forEach((beat, beatIndex) => {
      const beatStart = beat.startSec
      const beatEnd = beat.startSec + beat.durationSec

      if (beatStart < shotStart - EPSILON || beatEnd > shotEnd + EPSILON) {
        issues.push({
          code: "validation_failed",
          invariant: "I-7",
          path: ["shots", shotIndex, "beats", beatIndex],
          message: `beat "${beat.id}" [${beatStart}, ${beatEnd}] must lie within its shot's span [${shotStart}, ${shotEnd}].`,
        })
      }
    })
  })

  return issues
}

/** I-8: no two beats belonging to the same actor overlap in time (global, absolute time). */
function checkI8(graph: SceneGraph): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const byActor = new Map<
    string,
    { beat: Beat; shotIndex: number; beatIndex: number }[]
  >()

  graph.shots.forEach((shot, shotIndex) => {
    shot.beats.forEach((beat, beatIndex) => {
      const list = byActor.get(beat.actorId) ?? []
      list.push({ beat, shotIndex, beatIndex })
      byActor.set(beat.actorId, list)
    })
  })

  for (const entries of byActor.values()) {
    const sorted = [...entries].sort(
      (a, b) => a.beat.startSec - b.beat.startSec
    )
    for (let i = 1; i < sorted.length; i++) {
      const prevEntry = sorted[i - 1]
      const curEntry = sorted[i]
      if (!prevEntry || !curEntry) continue
      const prev = prevEntry.beat
      const cur = curEntry.beat
      const prevEnd = prev.startSec + prev.durationSec
      if (cur.startSec < prevEnd - EPSILON) {
        issues.push({
          code: "validation_failed",
          invariant: "I-8",
          path: ["shots", curEntry.shotIndex, "beats", curEntry.beatIndex],
          message: `beat "${cur.id}" overlaps beat "${prev.id}" for actor "${cur.actorId}".`,
        })
      }
    }
  }

  return issues
}

function refDanglingIssue(
  ref: Ref,
  path: (string | number)[],
  actorIds: ReadonlySet<string>,
  propIds: ReadonlySet<string>
): ValidationIssue | null {
  if (ref.kind === "actor" && !actorIds.has(ref.ref)) {
    return {
      code: "dangling_reference",
      invariant: "I-10",
      path,
      message: `reference to unknown actor "${ref.ref}".`,
    }
  }
  if (ref.kind === "prop" && !propIds.has(ref.ref)) {
    return {
      code: "dangling_reference",
      invariant: "I-10",
      path,
      message: `reference to unknown prop "${ref.ref}".`,
    }
  }
  return null
}

/** I-10: every actorId/propId/target.ref reference resolves to a real node. */
function checkI10(graph: SceneGraph): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const actorIds = new Set(graph.actors.map((a) => a.id))
  const propIds = new Set(graph.props.map((p) => p.id))

  graph.shots.forEach((shot, shotIndex) => {
    const subjectIssue = refDanglingIssue(
      shot.camera.subject,
      ["shots", shotIndex, "camera", "subject"],
      actorIds,
      propIds
    )
    if (subjectIssue) issues.push(subjectIssue)

    shot.beats.forEach((beat, beatIndex) => {
      if (!actorIds.has(beat.actorId)) {
        issues.push({
          code: "dangling_reference",
          invariant: "I-10",
          path: ["shots", shotIndex, "beats", beatIndex, "actorId"],
          message: `reference to unknown actor "${beat.actorId}".`,
        })
      }

      const params = beat.params
      if (params.action === "look_at" || params.action === "point") {
        const issue = refDanglingIssue(
          params.target,
          ["shots", shotIndex, "beats", beatIndex, "params", "target"],
          actorIds,
          propIds
        )
        if (issue) issues.push(issue)
      } else if (params.action === "sit" && params.target) {
        const issue = refDanglingIssue(
          params.target,
          ["shots", shotIndex, "beats", beatIndex, "params", "target"],
          actorIds,
          propIds
        )
        if (issue) issues.push(issue)
      }
    })
  })

  return issues
}

/**
 * I-11: colorTag.key is unique across actors in this graph.
 *
 * The other half of I-11 — actor.id is immutable for the project's lifetime
 * — cannot be checked from a single snapshot; there's no "previous graph" to
 * compare against here. It's enforced by construction instead: `patch.ts`'s
 * `applyPatch` has no op that can change `actor.id`, and that's covered by
 * a dedicated test rather than by `validate()`.
 */
function checkI11(graph: SceneGraph): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const seen = new Map<string, number>()

  graph.actors.forEach((actor, i) => {
    const firstIndex = seen.get(actor.colorTag.key)
    if (firstIndex !== undefined) {
      issues.push({
        code: "validation_failed",
        invariant: "I-11",
        path: ["actors", i, "colorTag", "key"],
        message: `colorTag.key "${actor.colorTag.key}" is already used by actors[${firstIndex}].`,
      })
    } else {
      seen.set(actor.colorTag.key, i)
    }
  })

  return issues
}

function checkVec3Bounds(
  vec3: Vec3,
  path: (string | number)[]
): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  const [x, y, z] = vec3

  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    issues.push({
      code: "validation_failed",
      invariant: "I-12",
      path,
      message: `coordinate [${x}, ${y}, ${z}] must be finite.`,
    })
    return issues
  }

  if (Math.abs(x) > 20 + EPSILON || Math.abs(z) > 20 + EPSILON) {
    issues.push({
      code: "validation_failed",
      invariant: "I-12",
      path,
      message: `coordinate [${x}, ${y}, ${z}]: |x| and |z| must be <= 20m.`,
    })
  }

  if (y < -EPSILON || y > 10 + EPSILON) {
    issues.push({
      code: "validation_failed",
      invariant: "I-12",
      path,
      message: `coordinate [${x}, ${y}, ${z}]: y must be within [0, 10]m.`,
    })
  }

  return issues
}

/**
 * I-12: coordinates are finite and bounded (|x|,|z| <= 20m, 0 <= y <= 10m).
 * This applies only to Vec3 fields that represent *positions* — not to
 * `Prop.size` or `Environment.ground.size`, which are dimensions.
 */
function checkI12(graph: SceneGraph): ValidationIssue[] {
  const issues: ValidationIssue[] = []

  graph.actors.forEach((actor, i) => {
    issues.push(
      ...checkVec3Bounds(actor.start.position, [
        "actors",
        i,
        "start",
        "position",
      ])
    )
  })

  graph.props.forEach((prop, i) => {
    issues.push(...checkVec3Bounds(prop.position, ["props", i, "position"]))
  })

  const checkRefPoint = (ref: Ref, path: (string | number)[]) => {
    if (ref.kind === "point") {
      issues.push(...checkVec3Bounds(ref.at, [...path, "at"]))
    }
  }

  graph.shots.forEach((shot, shotIndex) => {
    const camera = shot.camera
    issues.push(
      ...checkVec3Bounds(camera.start.position, [
        "shots",
        shotIndex,
        "camera",
        "start",
        "position",
      ]),
      ...checkVec3Bounds(camera.start.lookAt, [
        "shots",
        shotIndex,
        "camera",
        "start",
        "lookAt",
      ])
    )
    if (camera.end) {
      issues.push(
        ...checkVec3Bounds(camera.end.position, [
          "shots",
          shotIndex,
          "camera",
          "end",
          "position",
        ]),
        ...checkVec3Bounds(camera.end.lookAt, [
          "shots",
          shotIndex,
          "camera",
          "end",
          "lookAt",
        ])
      )
    }
    checkRefPoint(camera.subject, ["shots", shotIndex, "camera", "subject"])

    shot.beats.forEach((beat, beatIndex) => {
      const params = beat.params
      const beatPath = ["shots", shotIndex, "beats", beatIndex, "params"]
      if (params.action === "walk") {
        issues.push(...checkVec3Bounds(params.to, [...beatPath, "to"]))
      } else if (params.action === "look_at" || params.action === "point") {
        checkRefPoint(params.target, [...beatPath, "target"])
      } else if (params.action === "sit" && params.target) {
        checkRefPoint(params.target, [...beatPath, "target"])
      }
    })
  })

  return issues
}

const STAGE_2_CHECKS: ((graph: SceneGraph) => ValidationIssue[])[] = [
  checkI6,
  checkI7,
  checkI8,
  checkI10,
  checkI11,
  checkI12,
]

/**
 * Validates an (untyped) candidate graph. Never throws — see the file
 * header for the stage 1 / stage 2 split.
 */
export function validate(graph: unknown): ValidationResult {
  const parsed = SceneGraphSchema.safeParse(graph)

  if (!parsed.success) {
    return {
      valid: false,
      issues: parsed.error.issues.map(translateZodIssue),
    }
  }

  const issues = STAGE_2_CHECKS.flatMap((check) => check(parsed.data))

  if (issues.length > 0) {
    return { valid: false, issues }
  }

  return { valid: true, graph: parsed.data }
}
