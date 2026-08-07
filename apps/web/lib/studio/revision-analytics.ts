/**
 * Pure helpers that turn a `revise_scene` result's applied `PatchOp[]`
 * into `revision_succeeded`'s `revision_type`/`changed_node_count`
 * analytics properties (F-PS-011). Kept out of `scene-workflow.ts` so
 * they're unit-testable without the workflow/agent mocking that file's
 * tests already carry.
 *
 * SCHEMA GAP (flagged per this task's instructions rather than worked
 * around silently): `@previz/analytics`'s `RevisionTypeSchema` is
 * `"camera" | "blocking" | "timing" | "mixed"` — it has no "presentation"
 * category, but `@previz/agent`'s revision vocabulary
 * (`packages/agent/src/patch-schema.ts`) *does* include two presentation
 * ops (`set_actor_name`, `set_environment`) that touch neither camera,
 * blocking, nor timing. A patch made up only of those ops is classified
 * `"mixed"` below (the closest fallback the closed enum offers), even
 * though it doesn't actually touch more than one of the schema's own
 * three named kinds — this under-counts how often revisions are purely
 * cosmetic/presentation and over-counts `"mixed"`. Not fixable from
 * `apps/web` alone: the schema lives in `packages/analytics`, out of
 * scope for this task.
 */
import type { PatchOp } from "@previz/scene-graph"
import type { RevisionType } from "@previz/analytics"

type OpKind = "camera" | "blocking" | "timing" | "presentation"

function kindOf(op: PatchOp): OpKind {
  switch (op.op) {
    case "set_camera_framing":
    case "set_camera_move":
    case "set_camera_subject":
    case "nudge_camera":
      return "camera"
    case "move_actor":
    case "nudge_actor":
    case "face_actor":
    case "set_beat":
    case "remove_beat":
      return "blocking"
    case "set_shot_duration":
    case "add_shot":
    case "remove_shot":
    case "reorder_shots":
      return "timing"
    case "set_actor_name":
    case "set_environment":
      return "presentation"
  }
}

/**
 * Classifies an applied patch by which `RevisionTypeSchema` category it
 * belongs to. `"mixed"` covers both "genuinely touches more than one of
 * camera/blocking/timing" (F-PS-005 scope, matching the schema's own
 * doc comment) and, as a fallback, "touches only presentation ops" — see
 * this file's header for why the latter is a known imprecision, not a
 * bug.
 */
export function classifyRevisionType(ops: readonly PatchOp[]): RevisionType {
  const kinds = new Set(ops.map(kindOf))

  let onlyNamedKind: Exclude<OpKind, "presentation"> | null = null
  let sawMultipleNamedKinds = false
  for (const kind of kinds) {
    if (kind === "presentation") continue
    if (onlyNamedKind === null) {
      onlyNamedKind = kind
    } else {
      sawMultipleNamedKinds = true
    }
  }

  if (onlyNamedKind !== null && !sawMultipleNamedKinds && !kinds.has("presentation")) {
    return onlyNamedKind
  }
  // Either genuinely mixed (more than one of camera/blocking/timing), or
  // presentation-only (or empty) — see this file's header for why the
  // latter also falls back to "mixed" rather than throwing or guessing.
  return "mixed"
}

/**
 * "How many scene graph nodes the applied patch touched" — the distinct
 * set of node ids (shot/actor/beat, or a sentinel for the
 * environment-wide `set_environment`) referenced across `ops`.
 */
export function countChangedNodes(ops: readonly PatchOp[]): number {
  const ids = new Set<string>()

  for (const op of ops) {
    switch (op.op) {
      case "set_camera_framing":
      case "set_camera_move":
      case "set_camera_subject":
      case "nudge_camera":
      case "set_shot_duration":
      case "set_beat":
        ids.add(`shot:${op.shotId}`)
        break
      case "remove_beat":
        ids.add(`beat:${op.beatId}`)
        break
      case "move_actor":
      case "nudge_actor":
      case "face_actor":
      case "set_actor_name":
        ids.add(`actor:${op.actorId}`)
        break
      case "add_shot":
        ids.add(`shot:${op.shot.id}`)
        break
      case "remove_shot":
        ids.add(`shot:${op.shotId}`)
        break
      case "reorder_shots":
        for (const shotId of op.order) ids.add(`shot:${shotId}`)
        break
      case "set_environment":
        ids.add("environment")
        break
    }
  }

  return ids.size
}
