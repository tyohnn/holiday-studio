/**
 * Turns an actor's beat list into a resolved `ActorFrame` at an arbitrary
 * `t`, including the §3 beat-boundary crossfade: "beat 경계에서는 0.2초
 * 크로스페이드로 JointPose를 보간해 튀는 것을 막는다. 크로스페이드도
 * t의 함수이므로 결정론이 유지된다. beat가 없는 구간은 idle."
 *
 * The beats for one actor never overlap in time (I-8), but they also don't
 * have to be contiguous — there can be gaps. This module first turns the
 * beat list into a gapless list of "segments" (real beats plus synthetic
 * `idle` segments filling any gaps, from `0` to `meta.totalDurationSec`),
 * then evaluates whichever segment covers `t`, optionally blended with the
 * tail of the previous segment for the first 0.2s.
 */

import type { Actor, ActorId, Beat, BeatAction, SceneGraph } from "@previz/scene-graph"
import { ACTIONS } from "./actions/index.js"
import { lerpJointPose, mergeJointPose, restJointPose, type JointPose } from "./rig.js"
import { clamp01, lerpAngle, lerpVec3 } from "./internal/math.js"
import type { RootPose } from "./root-timeline.js"

/** §3: "beat 경계에서는 0.2초 크로스페이드". */
export const CROSSFADE_SEC = 0.2

export type Action = BeatAction

export type ActorFrame = {
  root: RootPose
  joints: JointPose
  activeAction: Action
  actionProgress: number
}

type Segment = { beat: Beat; startSec: number; durationSec: number }

/** Deterministic id (no shared counter/state) so two evaluations of the same graph never diverge. */
function syntheticIdleBeat(actorId: ActorId, startSec: number, durationSec: number): Beat {
  return {
    id: `__gap_idle_${actorId}_${startSec}_${durationSec}__`,
    actorId,
    action: "idle",
    startSec,
    durationSec,
    params: { action: "idle" },
  }
}

/** Gapless list of segments spanning `[0, meta.totalDurationSec)` for one actor. Always non-empty. */
export function buildActorSegments(actorId: ActorId, graph: SceneGraph): Segment[] {
  const totalDurationSec = graph.meta.totalDurationSec
  const beats = graph.shots
    .flatMap((shot) => shot.beats)
    .filter((beat) => beat.actorId === actorId)
    .slice()
    .sort((a, b) => a.startSec - b.startSec)

  const segments: Segment[] = []
  let cursor = 0
  for (const beat of beats) {
    if (beat.startSec > cursor) {
      segments.push({
        beat: syntheticIdleBeat(actorId, cursor, beat.startSec - cursor),
        startSec: cursor,
        durationSec: beat.startSec - cursor,
      })
    }
    segments.push({ beat, startSec: beat.startSec, durationSec: beat.durationSec })
    cursor = beat.startSec + beat.durationSec
  }
  if (cursor < totalDurationSec) {
    segments.push({
      beat: syntheticIdleBeat(actorId, cursor, totalDurationSec - cursor),
      startSec: cursor,
      durationSec: totalDurationSec - cursor,
    })
  }
  if (segments.length === 0) {
    segments.push({
      beat: syntheticIdleBeat(actorId, 0, totalDurationSec),
      startSec: 0,
      durationSec: totalDurationSec,
    })
  }
  return segments
}

function findSegmentIndex(segments: Segment[], tGlobal: number): number {
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[i]
    if (segment === undefined) continue
    const end = segment.startSec + segment.durationSec
    const isLast = i === segments.length - 1
    if (tGlobal < end || (isLast && tGlobal <= end)) {
      return i
    }
  }
  return segments.length - 1
}

type ResolvedPose = { root: RootPose; joints: JointPose; action: Action; progress: number }

function poseAtSegment(segment: Segment, tGlobal: number, actor: Actor, graph: SceneGraph): ResolvedPose {
  const localT01 =
    segment.durationSec > 0 ? clamp01((tGlobal - segment.startSec) / segment.durationSec) : 1
  const actionFn = ACTIONS[segment.beat.action]
  const result = actionFn(segment.beat, localT01, actor, graph)
  const joints = mergeJointPose(restJointPose(actor.heightM), result.joints)
  return { root: result.root, joints, action: segment.beat.action, progress: localT01 }
}

/** Resolves one actor's fully-blended frame at `tGlobal` (already clamped into `[0, meta.totalDurationSec]` by the caller). */
export function evaluateActorFrame(actor: Actor, graph: SceneGraph, tGlobal: number): ActorFrame {
  const segments = buildActorSegments(actor.id, graph)
  const index = findSegmentIndex(segments, tGlobal)
  const segment = segments[index]
  if (segment === undefined) {
    throw new Error(`timeline: no segment resolved for actor "${actor.id}" at t=${tGlobal}`)
  }

  const current = poseAtSegment(segment, tGlobal, actor, graph)
  const sinceSegmentStart = tGlobal - segment.startSec

  if (index > 0 && sinceSegmentStart < CROSSFADE_SEC) {
    const previousSegment = segments[index - 1]
    if (previousSegment !== undefined) {
      const previousEnd = previousSegment.startSec + previousSegment.durationSec
      const previous = poseAtSegment(previousSegment, previousEnd, actor, graph)
      const weight = clamp01(sinceSegmentStart / CROSSFADE_SEC)
      return {
        root: {
          position: lerpVec3(previous.root.position, current.root.position, weight),
          rotationY: lerpAngle(previous.root.rotationY, current.root.rotationY, weight),
        },
        joints: lerpJointPose(previous.joints, current.joints, weight),
        activeAction: current.action,
        actionProgress: current.progress,
      }
    }
  }

  return {
    root: current.root,
    joints: current.joints,
    activeAction: current.action,
    actionProgress: current.progress,
  }
}
