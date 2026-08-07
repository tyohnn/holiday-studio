/**
 * The domain patch contract (§4, F-PS-005). Revisions are expressed as
 * `PatchOp[]`, never as a full graph re-generation.
 *
 * `applyPatch` pipeline, exactly as specified:
 *   1. Apply every op atomically — one failure rolls back the whole batch.
 *   2. `normalize()` — recompute shot index/startSec, totalDurationSec, and
 *      re-resolve camera numerics for shots whose camera intent or subject
 *      actually changed.
 *   3. `clamp()` — meaning-preserving bound reduction, collecting reports.
 *   4. `validate()` — failure rolls back the whole batch and returns a
 *      reason code; nothing is returned but the original graph.
 *
 * Minimality (F-PS-005 / US-PS-004): a camera-only patch leaves
 * `actors`/`props`/every `beats` array deep-equal to the input, and an
 * actor-only patch (that doesn't move a camera subject) leaves every
 * shot's `camera` deep-equal to the input. This is achieved by tracking
 * exactly which shots' cameras need re-resolution (`dirtyShotIds`) and
 * which actors moved/rotated (`changedActorIds`) while applying ops, and
 * only recomputing camera numerics for shots that intersect one of those
 * sets — everything else is carried over unchanged. `applyPatch` never
 * mutates its input: every step reads a `structuredClone`d copy and
 * produces a new value.
 *
 * `applyPatch` never touches `actor.id`, `colorTag.key`, or
 * `meta.sourcePrompt` — no op in `PatchOp` can target those fields.
 */

import { resolveCamera } from "./camera"
import { clamp, type ClampReport } from "./clamp"
import {
  forwardToYaw,
  rotateAroundY,
  subtract as vecSubtract,
  yawToForward,
} from "./internal/vec3"
import { resolveRefPosition } from "./internal/refs"
import type {
  ActorId,
  Beat,
  Camera,
  Environment,
  Ref,
  SceneGraph,
  Shot,
  Vec3,
} from "./schema"
import { type ReasonCode, type ValidationIssue, validate } from "./validate"

// ---------------------------------------------------------------------------
// PatchOp
// ---------------------------------------------------------------------------

export type NudgeCameraAxis = "in" | "out" | "left" | "right" | "up" | "down"
export type NudgeActorDirection = "left" | "right" | "forward" | "back"

export type PatchOp =
  // camera
  | { op: "set_camera_framing"; shotId: string; framing: Camera["framing"] }
  | { op: "set_camera_move"; shotId: string; move: Camera["move"] }
  | { op: "set_camera_subject"; shotId: string; subject: Ref }
  | {
      op: "nudge_camera"
      shotId: string
      axis: NudgeCameraAxis
      meters: number
    }
  // blocking
  | { op: "move_actor"; actorId: ActorId; to: Vec3 }
  | {
      op: "nudge_actor"
      actorId: ActorId
      direction: NudgeActorDirection
      meters: number
    }
  | { op: "face_actor"; actorId: ActorId; target: Ref }
  | { op: "set_beat"; shotId: string; beat: Beat }
  | { op: "remove_beat"; beatId: string }
  // timing
  | { op: "set_shot_duration"; shotId: string; durationSec: number }
  | {
      op: "add_shot"
      afterShotId: string | null
      shot: Omit<Shot, "index" | "startSec">
    }
  | { op: "remove_shot"; shotId: string }
  | { op: "reorder_shots"; order: string[] }
  // presentation
  | { op: "set_actor_name"; actorId: ActorId; name: string }
  | { op: "set_environment"; patch: Partial<Environment> }

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------

export type PatchResult =
  | { ok: true; graph: SceneGraph; clampReports: ClampReport[] }
  | {
      ok: false
      reason: ReasonCode
      message: string
      issues?: ValidationIssue[]
    }

type OpFailure = { reason: ReasonCode; message: string }

// ---------------------------------------------------------------------------
// Tracking (drives normalize()'s minimal camera re-resolution)
// ---------------------------------------------------------------------------

type Tracking = {
  /** Shots whose camera.start/end must be re-derived via resolveCamera, regardless of subject movement. */
  dirtyShotIds: Set<string>
  /** Actors whose position or rotationY changed this patch — any shot whose subject is one of these also needs re-derivation. */
  changedActorIds: Set<ActorId>
  /** Shots with an accumulated manual nudge to apply *after* any re-derivation (nudges are cumulative deltas, never re-derived away). */
  nudges: Map<string, { axis: NudgeCameraAxis; meters: number }[]>
}

function createTracking(): Tracking {
  return {
    dirtyShotIds: new Set(),
    changedActorIds: new Set(),
    nudges: new Map(),
  }
}

// ---------------------------------------------------------------------------
// Op application
// ---------------------------------------------------------------------------

function findShotIndex(graph: SceneGraph, shotId: string): number {
  return graph.shots.findIndex((s) => s.id === shotId)
}

function findActorIndex(graph: SceneGraph, actorId: ActorId): number {
  return graph.actors.findIndex((a) => a.id === actorId)
}

function updateShotAt(
  graph: SceneGraph,
  index: number,
  updater: (shot: Shot) => Shot
): SceneGraph {
  const shots = graph.shots.slice()
  const current = shots[index]
  if (!current) return graph
  shots[index] = updater(current)
  return { ...graph, shots }
}

function applyOne(
  graph: SceneGraph,
  op: PatchOp,
  tracking: Tracking
): { ok: true; graph: SceneGraph } | { ok: false; failure: OpFailure } {
  switch (op.op) {
    case "set_camera_framing": {
      const i = findShotIndex(graph, op.shotId)
      if (i === -1) return notFound("shot", op.shotId)
      tracking.dirtyShotIds.add(op.shotId)
      return {
        ok: true,
        graph: updateShotAt(graph, i, (shot) => ({
          ...shot,
          camera: { ...shot.camera, framing: op.framing },
        })),
      }
    }

    case "set_camera_move": {
      const i = findShotIndex(graph, op.shotId)
      if (i === -1) return notFound("shot", op.shotId)
      tracking.dirtyShotIds.add(op.shotId)
      return {
        ok: true,
        graph: updateShotAt(graph, i, (shot) => ({
          ...shot,
          camera: { ...shot.camera, move: op.move },
        })),
      }
    }

    case "set_camera_subject": {
      const i = findShotIndex(graph, op.shotId)
      if (i === -1) return notFound("shot", op.shotId)
      tracking.dirtyShotIds.add(op.shotId)
      return {
        ok: true,
        graph: updateShotAt(graph, i, (shot) => ({
          ...shot,
          camera: { ...shot.camera, subject: op.subject },
        })),
      }
    }

    case "nudge_camera": {
      const i = findShotIndex(graph, op.shotId)
      if (i === -1) return notFound("shot", op.shotId)
      const list = tracking.nudges.get(op.shotId) ?? []
      list.push({ axis: op.axis, meters: op.meters })
      tracking.nudges.set(op.shotId, list)
      return { ok: true, graph }
    }

    case "move_actor": {
      const i = findActorIndex(graph, op.actorId)
      if (i === -1) return notFound("actor", op.actorId)
      tracking.changedActorIds.add(op.actorId)
      const actors = graph.actors.slice()
      const current = actors[i]
      if (!current) return notFound("actor", op.actorId)
      actors[i] = { ...current, start: { ...current.start, position: op.to } }
      return { ok: true, graph: { ...graph, actors } }
    }

    case "nudge_actor": {
      const i = findActorIndex(graph, op.actorId)
      if (i === -1) return notFound("actor", op.actorId)
      const actors = graph.actors.slice()
      const current = actors[i]
      if (!current) return notFound("actor", op.actorId)
      tracking.changedActorIds.add(op.actorId)
      const forward = yawToForward(current.start.rotationY)
      const right = rotateAroundY(forward, 90)
      const deltaVector: Vec3 =
        op.direction === "forward"
          ? forward
          : op.direction === "back"
            ? [-forward[0], -forward[1], -forward[2]]
            : op.direction === "right"
              ? right
              : [-right[0], -right[1], -right[2]]
      const position: Vec3 = [
        current.start.position[0] + deltaVector[0] * op.meters,
        current.start.position[1] + deltaVector[1] * op.meters,
        current.start.position[2] + deltaVector[2] * op.meters,
      ]
      actors[i] = { ...current, start: { ...current.start, position } }
      return { ok: true, graph: { ...graph, actors } }
    }

    case "face_actor": {
      const i = findActorIndex(graph, op.actorId)
      if (i === -1) return notFound("actor", op.actorId)
      const actors = graph.actors.slice()
      const current = actors[i]
      if (!current) return notFound("actor", op.actorId)
      const targetPosition = resolveRefPosition(op.target, graph)
      if (!targetPosition) {
        return {
          ok: false,
          failure: {
            reason: "dangling_reference",
            message: `face_actor target does not resolve to an existing actor/prop.`,
          },
        }
      }
      const direction = vecSubtract(targetPosition, current.start.position)
      const horizontal: Vec3 = [direction[0], 0, direction[2]]
      if (horizontal[0] === 0 && horizontal[2] === 0) {
        // Degenerate case: target is directly above/below/at the actor.
        // Nothing sensible to rotate toward — leave rotationY unchanged.
        return { ok: true, graph }
      }
      tracking.changedActorIds.add(op.actorId)
      const rotationY = forwardToYaw(horizontal)
      actors[i] = { ...current, start: { ...current.start, rotationY } }
      return { ok: true, graph: { ...graph, actors } }
    }

    case "set_beat": {
      const i = findShotIndex(graph, op.shotId)
      if (i === -1) return notFound("shot", op.shotId)
      // Beat ids are global: remove any existing occurrence first, then
      // (re)insert into the target shot — this is an upsert, not an append.
      const shots = graph.shots.map((shot) => ({
        ...shot,
        beats: shot.beats.filter((b) => b.id !== op.beat.id),
      }))
      const target = shots[i]
      if (!target) return notFound("shot", op.shotId)
      shots[i] = { ...target, beats: [...target.beats, op.beat] }
      return { ok: true, graph: { ...graph, shots } }
    }

    case "remove_beat": {
      const exists = graph.shots.some((shot) =>
        shot.beats.some((b) => b.id === op.beatId)
      )
      if (!exists) return notFound("beat", op.beatId)
      return {
        ok: true,
        graph: {
          ...graph,
          shots: graph.shots.map((shot) => ({
            ...shot,
            beats: shot.beats.filter((b) => b.id !== op.beatId),
          })),
        },
      }
    }

    case "set_shot_duration": {
      const i = findShotIndex(graph, op.shotId)
      if (i === -1) return notFound("shot", op.shotId)
      return {
        ok: true,
        graph: updateShotAt(graph, i, (shot) => ({
          ...shot,
          durationSec: op.durationSec,
        })),
      }
    }

    case "add_shot": {
      if (
        op.afterShotId !== null &&
        findShotIndex(graph, op.afterShotId) === -1
      ) {
        return notFound("shot", op.afterShotId)
      }
      // Placeholder index/startSec — normalize() recomputes both from array
      // order right after this op is applied.
      const newShot: Shot = { ...op.shot, index: 0, startSec: 0 }
      const insertAt =
        op.afterShotId === null ? 0 : findShotIndex(graph, op.afterShotId) + 1
      const shots = graph.shots.slice()
      shots.splice(insertAt, 0, newShot)
      tracking.dirtyShotIds.add(newShot.id)
      return { ok: true, graph: { ...graph, shots } }
    }

    case "remove_shot": {
      const i = findShotIndex(graph, op.shotId)
      if (i === -1) return notFound("shot", op.shotId)
      const shots = graph.shots.slice()
      shots.splice(i, 1)
      return { ok: true, graph: { ...graph, shots } }
    }

    case "reorder_shots": {
      const currentIds = graph.shots.map((s) => s.id)
      const currentSet = new Set(currentIds)
      const orderSet = new Set(op.order)
      const unknown = op.order.find((id) => !currentSet.has(id))
      if (unknown) return notFound("shot", unknown)
      if (
        orderSet.size !== currentIds.length ||
        op.order.length !== currentIds.length
      ) {
        return {
          ok: false,
          failure: {
            reason: "validation_failed",
            message: `reorder_shots.order must be a permutation of the current ${currentIds.length} shot ids.`,
          },
        }
      }
      const byId = new Map(graph.shots.map((s) => [s.id, s]))
      const shots = op.order.map((id) => {
        const shot = byId.get(id)
        // Safe: id membership already checked above.
        return shot as Shot
      })
      return { ok: true, graph: { ...graph, shots } }
    }

    case "set_actor_name": {
      const i = findActorIndex(graph, op.actorId)
      if (i === -1) return notFound("actor", op.actorId)
      const actors = graph.actors.slice()
      const current = actors[i]
      if (!current) return notFound("actor", op.actorId)
      actors[i] = { ...current, name: op.name }
      return { ok: true, graph: { ...graph, actors } }
    }

    case "set_environment": {
      return {
        ok: true,
        graph: { ...graph, environment: { ...graph.environment, ...op.patch } },
      }
    }
  }
}

function notFound(
  kind: "shot" | "actor" | "beat",
  id: string
): { ok: false; failure: OpFailure } {
  const label = kind === "shot" ? "샷" : kind === "actor" ? "배우" : "beat"
  return {
    ok: false,
    failure: {
      reason: "dangling_reference",
      message: `${label} "${id}"을(를) 찾을 수 없습니다.`,
    },
  }
}

function applyOps(
  graph: SceneGraph,
  ops: PatchOp[]
):
  | { ok: true; graph: SceneGraph; tracking: Tracking }
  | { ok: false; failure: OpFailure } {
  let current = graph
  const tracking = createTracking()

  for (const op of ops) {
    const result = applyOne(current, op, tracking)
    if (!result.ok) return { ok: false, failure: result.failure }
    current = result.graph
  }

  return { ok: true, graph: current, tracking }
}

// ---------------------------------------------------------------------------
// nudge_camera application (raw positional delta, applied after re-derivation)
// ---------------------------------------------------------------------------

function applyCameraNudge(
  pose: Camera["start"],
  axis: NudgeCameraAxis,
  meters: number
) {
  const viewDir = vecSubtract(pose.lookAt, pose.position)
  const viewLen = Math.sqrt(viewDir[0] ** 2 + viewDir[1] ** 2 + viewDir[2] ** 2)
  const forward: Vec3 =
    viewLen > 0
      ? [viewDir[0] / viewLen, viewDir[1] / viewLen, viewDir[2] / viewLen]
      : [0, 0, 1]
  const horizontalForward: Vec3 = [forward[0], 0, forward[2]]
  const right = rotateAroundY(horizontalForward, 90)

  let delta: Vec3 = [0, 0, 0]
  switch (axis) {
    case "in":
      delta = [forward[0] * meters, forward[1] * meters, forward[2] * meters]
      break
    case "out":
      delta = [-forward[0] * meters, -forward[1] * meters, -forward[2] * meters]
      break
    case "right":
      delta = [right[0] * meters, right[1] * meters, right[2] * meters]
      break
    case "left":
      delta = [-right[0] * meters, -right[1] * meters, -right[2] * meters]
      break
    case "up":
      delta = [0, meters, 0]
      break
    case "down":
      delta = [0, -meters, 0]
      break
  }

  return {
    ...pose,
    position: [
      pose.position[0] + delta[0],
      pose.position[1] + delta[1],
      pose.position[2] + delta[2],
    ] as Vec3,
  }
}

// ---------------------------------------------------------------------------
// normalize()
// ---------------------------------------------------------------------------

function normalize(graph: SceneGraph, tracking: Tracking): SceneGraph {
  let shots = graph.shots.map((shot, index) => ({ ...shot, index }))

  // Absolute timing pass FIRST. Beats are stored in absolute time (§2), but
  // a shot's own startSec is recomputed here from array order + durations —
  // e.g. removing/adding/reordering a shot shifts every later shot's
  // startSec. Without also shifting that shot's beats by the same delta,
  // they'd be left pointing at their *old* absolute time and fall outside
  // their shot's new span (I-7). A shot whose own duration merely changed
  // (not its position) gets delta 0 here — if its existing beats no longer
  // fit the new (shorter) duration, that's a real conflict the op's caller
  // needs to resolve, not something normalize() should paper over, so it's
  // left to surface as an I-7 validation failure instead.
  //
  // This must run *before* camera re-resolution below: `resolveCamera`
  // reads an actor-subject's position via `rootPositionAndYawAt`, which
  // chains through that actor's `walk` beats by their *absolute* `startSec`
  // (01-scene-graph.md §2's ordering constraint). Resolving cameras against
  // stale beat times would compute poses for the wrong instant.
  let cursor = 0
  shots = shots.map((shot) => {
    const startSec = cursor
    cursor += shot.durationSec
    const delta = startSec - shot.startSec
    const beats =
      delta !== 0
        ? shot.beats.map((beat) => ({
            ...beat,
            startSec: beat.startSec + delta,
          }))
        : shot.beats
    return { ...shot, startSec, beats }
  })

  const graphWithTiming: SceneGraph = {
    ...graph,
    meta: { ...graph.meta, totalDurationSec: cursor },
    shots,
  }

  shots = shots.map((shot) => {
    const subjectIsChangedActor =
      shot.camera.subject.kind === "actor" &&
      tracking.changedActorIds.has(shot.camera.subject.ref)

    let camera = shot.camera
    if (tracking.dirtyShotIds.has(shot.id) || subjectIsChangedActor) {
      const resolved = resolveCamera(
        {
          framing: shot.camera.framing,
          move: shot.camera.move,
          subject: shot.camera.subject,
        },
        graphWithTiming,
        { startSec: shot.startSec, durationSec: shot.durationSec }
      )
      camera = { ...shot.camera, start: resolved.start, end: resolved.end }
    }

    const nudges = tracking.nudges.get(shot.id)
    if (nudges && nudges.length > 0) {
      let start = camera.start
      let end = camera.end
      for (const { axis, meters } of nudges) {
        start = applyCameraNudge(start, axis, meters)
        if (end) end = applyCameraNudge(end, axis, meters)
      }
      camera = { ...camera, start, end }
    }

    return { ...shot, camera }
  })

  return { ...graphWithTiming, shots }
}

// ---------------------------------------------------------------------------
// applyPatch
// ---------------------------------------------------------------------------

const REASON_PRIORITY: ReasonCode[] = [
  "unsupported_action",
  "dangling_reference",
  "out_of_scope",
  "ambiguous_revision",
  "validation_failed",
  "structured_output_failed",
]

function pickPrimaryReason(issues: ValidationIssue[]): ReasonCode {
  for (const reason of REASON_PRIORITY) {
    if (issues.some((issue) => issue.code === reason)) return reason
  }
  return "validation_failed"
}

/**
 * Applies a batch of `PatchOp`s to `graph`. Never mutates `graph`. Either
 * returns the new, validated graph plus any `ClampReport`s, or rolls back
 * to (a clone of) the original graph and returns a failure reason.
 */
export function applyPatch(graph: SceneGraph, ops: PatchOp[]): PatchResult {
  const working = structuredClone(graph)

  const applied = applyOps(working, ops)
  if (!applied.ok) {
    return {
      ok: false,
      reason: applied.failure.reason,
      message: applied.failure.message,
    }
  }

  const normalized = normalize(applied.graph, applied.tracking)
  const clamped = clamp(normalized)
  const validated = validate(clamped.graph)

  if (!validated.valid) {
    return {
      ok: false,
      reason: pickPrimaryReason(validated.issues),
      message:
        "패치를 적용한 결과가 검증을 통과하지 못해 이전 버전으로 되돌렸습니다.",
      issues: validated.issues,
    }
  }

  return { ok: true, graph: validated.graph, clampReports: clamped.reports }
}
