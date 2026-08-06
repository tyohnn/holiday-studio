/**
 * Meaning-preserving reduction to the v0.1 bounds (§0, D-08). `clamp` never
 * rejects an over-limit graph — it reduces it and explains what it did via
 * `ClampReport[]` (Korean `humanMessage`, per FR-01 / US-PS-001).
 *
 * Runs in this order (each stage operates on the previous stage's output,
 * so e.g. prop distance-from-subject is computed *after* actor drops have
 * already repointed any camera subjects that pointed at a removed actor):
 *   1. shots:   4+   -> merge the trailing shots down to 3
 *   2. actors:  3+   -> drop the least-involved (fewest beats) down to 2
 *   3. props:   6+   -> drop the farthest-from-camera-subjects down to 5
 *   4. duration: >15 -> scale all shot durations down proportionally
 *                <5  -> scale all shot durations up proportionally
 *
 * Note on the "actors 3+" rule: `ActorId` is a closed 2-value enum
 * (`"actor_a" | "actor_b"`, §2), so a *valid* graph can only ever name 2
 * distinct actors. The only way `actors.length` exceeds 2 is a duplicate
 * `id` in the array (TS/zod don't forbid that at the array level) — this
 * looks like an upstream-agent malformation case more than a "user asked
 * for 3 actors" case. This is flagged in the implementation report as a
 * likely spec inconsistency between I-4 and the `ActorId` type. `clamp`
 * still implements the rule faithfully (drop least-involved entries by
 * array position until at most 2 remain).
 */

import type { Beat, Prop, Ref, SceneGraph, Shot, Vec3 } from "./schema.js"
import { resolveRefPosition } from "./internal/refs.js"

export type ClampRule =
  | "shots_merged"
  | "actors_dropped"
  | "props_dropped"
  | "duration_scaled"

export type ClampReport = {
  rule: ClampRule
  before: unknown
  after: unknown
  humanMessage: string
}

export type ClampResult = {
  graph: SceneGraph
  reports: ClampReport[]
}

const MAX_SHOTS = 3
const MAX_ACTORS = 2
const MAX_PROPS = 5
const MIN_DURATION_SEC = 5
const MAX_DURATION_SEC = 15

function distance(a: Vec3, b: Vec3): number {
  const dx = a[0] - b[0]
  const dy = a[1] - b[1]
  const dz = a[2] - b[2]
  return Math.sqrt(dx * dx + dy * dy + dz * dz)
}

function remapRef(ref: Ref, remap: (ref: Ref) => Ref): Ref {
  return remap(ref)
}

/** Applies `remap` to every `Ref` reachable from `graph` (camera subjects + beat targets). */
function mapAllRefs(graph: SceneGraph, remap: (ref: Ref) => Ref): SceneGraph {
  return {
    ...graph,
    shots: graph.shots.map((shot) => ({
      ...shot,
      camera: {
        ...shot.camera,
        subject: remapRef(shot.camera.subject, remap),
      },
      beats: shot.beats.map((beat) => {
        const params = beat.params
        if (params.action === "look_at" || params.action === "point") {
          return {
            ...beat,
            params: { ...params, target: remapRef(params.target, remap) },
          }
        }
        if (params.action === "sit" && params.target) {
          return {
            ...beat,
            params: { ...params, target: remapRef(params.target, remap) },
          }
        }
        return beat
      }),
    })),
  }
}

// ---------------------------------------------------------------------------
// 1. shots: 4+ -> merge trailing shots down to 3
// ---------------------------------------------------------------------------

function mergeShotPair(a: Shot, b: Shot): Shot {
  return {
    // Keep the earlier shot's identity/camera intent; it now covers the
    // combined span. Beats are absolute-time, so they move over unchanged.
    id: a.id,
    index: a.index,
    startSec: a.startSec,
    durationSec: a.durationSec + b.durationSec,
    camera: a.camera,
    beats: [...a.beats, ...b.beats],
  }
}

function clampShots(graph: SceneGraph): {
  graph: SceneGraph
  report: ClampReport | null
} {
  if (graph.shots.length <= MAX_SHOTS) return { graph, report: null }

  const beforeCount = graph.shots.length
  let shots = graph.shots

  while (shots.length > MAX_SHOTS) {
    const last = shots[shots.length - 1]
    const secondLast = shots[shots.length - 2]
    if (!last || !secondLast) break
    const merged = mergeShotPair(secondLast, last)
    shots = [...shots.slice(0, -2), merged]
  }

  shots = shots.map((shot, i) => ({ ...shot, index: i }))

  return {
    graph: { ...graph, shots },
    report: {
      rule: "shots_merged",
      before: beforeCount,
      after: shots.length,
      humanMessage: `샷이 ${beforeCount}개라 마지막 샷들을 병합해 ${shots.length}개로 줄였습니다.`,
    },
  }
}

// ---------------------------------------------------------------------------
// 2. actors: 3+ -> drop least-involved down to 2, repoint dangling refs
// ---------------------------------------------------------------------------

function countBeatsByActorId(graph: SceneGraph): Map<string, number> {
  const counts = new Map<string, number>()
  for (const shot of graph.shots) {
    for (const beat of shot.beats) {
      counts.set(beat.actorId, (counts.get(beat.actorId) ?? 0) + 1)
    }
  }
  return counts
}

function clampActors(graph: SceneGraph): {
  graph: SceneGraph
  report: ClampReport | null
} {
  if (graph.actors.length <= MAX_ACTORS) return { graph, report: null }

  const beforeCount = graph.actors.length
  const beatCounts = countBeatsByActorId(graph)

  const ranked = graph.actors
    .map((actor, arrayIndex) => ({
      actor,
      arrayIndex,
      beats: beatCounts.get(actor.id) ?? 0,
    }))
    .sort((x, y) => x.beats - y.beats || x.arrayIndex - y.arrayIndex)

  const dropCount = graph.actors.length - MAX_ACTORS
  const dropped = new Set(ranked.slice(0, dropCount).map((r) => r.arrayIndex))
  const survivors = graph.actors.filter((_, i) => !dropped.has(i))
  const droppedActors = graph.actors.filter((_, i) => dropped.has(i))

  // Redirect target for dangling actor refs: the surviving actor with the
  // most beats (falls back to the first survivor).
  const primarySurvivor = [...survivors].sort(
    (x, y) => (beatCounts.get(y.id) ?? 0) - (beatCounts.get(x.id) ?? 0)
  )[0]
  const droppedIds = new Set(droppedActors.map((a) => a.id))

  let next: SceneGraph = { ...graph, actors: survivors }
  next = {
    ...next,
    shots: next.shots.map((shot) => ({
      ...shot,
      beats: shot.beats.filter((beat) => !droppedIds.has(beat.actorId)),
    })),
  }
  if (primarySurvivor) {
    next = mapAllRefs(next, (ref) =>
      ref.kind === "actor" && droppedIds.has(ref.ref)
        ? { kind: "actor", ref: primarySurvivor.id }
        : ref
    )
  }

  return {
    graph: next,
    report: {
      rule: "actors_dropped",
      before: beforeCount,
      after: survivors.length,
      humanMessage: `배우가 ${beforeCount}명이라 대사·행동 비중이 가장 적은 ${droppedActors
        .map((a) => a.name)
        .join(", ")}(을)를 제외하고 ${survivors.length}명으로 줄였습니다.`,
    },
  }
}

// ---------------------------------------------------------------------------
// 3. props: 6+ -> drop farthest from camera subjects, down to 5
// ---------------------------------------------------------------------------

function clampProps(graph: SceneGraph): {
  graph: SceneGraph
  report: ClampReport | null
} {
  if (graph.props.length <= MAX_PROPS) return { graph, report: null }

  const beforeCount = graph.props.length

  const subjectPositions = graph.shots
    .map((shot) => resolveRefPosition(shot.camera.subject, graph))
    .filter((v): v is Vec3 => v !== null)

  const distanceScore = (prop: Prop): number => {
    if (subjectPositions.length === 0) return 0
    return Math.min(
      ...subjectPositions.map((pos) => distance(pos, prop.position))
    )
  }

  const ranked = graph.props
    .map((prop, arrayIndex) => ({
      prop,
      arrayIndex,
      score: distanceScore(prop),
    }))
    .sort((x, y) => y.score - x.score || y.arrayIndex - x.arrayIndex)

  const dropCount = graph.props.length - MAX_PROPS
  const dropped = new Set(ranked.slice(0, dropCount).map((r) => r.arrayIndex))
  const survivors = graph.props.filter((_, i) => !dropped.has(i))
  const droppedProps = graph.props.filter((_, i) => dropped.has(i))
  const droppedById = new Map(droppedProps.map((p) => [p.id, p]))

  const next = mapAllRefs({ ...graph, props: survivors }, (ref) => {
    if (ref.kind === "prop" && droppedById.has(ref.ref)) {
      const removed = droppedById.get(ref.ref)
      return removed ? { kind: "point", at: removed.position } : ref
    }
    return ref
  })

  return {
    graph: next,
    report: {
      rule: "props_dropped",
      before: beforeCount,
      after: survivors.length,
      humanMessage: `소품이 ${beforeCount}개라 카메라가 보는 대상에서 가장 먼 ${droppedProps
        .map((p) => p.name)
        .join(", ")}(을)를 제외하고 ${survivors.length}개로 줄였습니다.`,
    },
  }
}

// ---------------------------------------------------------------------------
// 4. duration: outside [5, 15] -> scale shot durations proportionally
// ---------------------------------------------------------------------------

function clampDuration(graph: SceneGraph): {
  graph: SceneGraph
  report: ClampReport | null
} {
  const total = graph.meta.totalDurationSec
  if (total >= MIN_DURATION_SEC && total <= MAX_DURATION_SEC) {
    return { graph, report: null }
  }

  const target = total > MAX_DURATION_SEC ? MAX_DURATION_SEC : MIN_DURATION_SEC
  const sumShotDurations = graph.shots.reduce(
    (sum, s) => sum + s.durationSec,
    0
  )
  const factor = sumShotDurations > 0 ? target / sumShotDurations : 1
  const evenShare = target / Math.max(graph.shots.length, 1)

  let cursor = 0
  const shots = graph.shots.map((shot) => {
    const newDuration =
      sumShotDurations > 0 ? shot.durationSec * factor : evenShare
    const newShot: Shot = {
      ...shot,
      startSec: cursor,
      durationSec: newDuration,
      beats: shot.beats.map((beat) =>
        scaleBeat(beat, factor, sumShotDurations > 0)
      ),
    }
    cursor += newDuration
    return newShot
  })

  return {
    graph: {
      ...graph,
      meta: { ...graph.meta, totalDurationSec: target },
      shots,
    },
    report: {
      rule: "duration_scaled",
      before: total,
      after: target,
      humanMessage:
        total > MAX_DURATION_SEC
          ? `길이가 ${total}초라 상한(${MAX_DURATION_SEC}초)에 맞춰 모든 샷 길이를 비례 축소했습니다.`
          : `길이가 ${total}초라 하한(${MIN_DURATION_SEC}초)에 맞춰 모든 샷 길이를 비례 확대했습니다.`,
    },
  }
}

function scaleBeat(beat: Beat, factor: number, proportional: boolean): Beat {
  if (!proportional) return beat
  return {
    ...beat,
    startSec: beat.startSec * factor,
    durationSec: beat.durationSec * factor,
  }
}

// ---------------------------------------------------------------------------
// public API
// ---------------------------------------------------------------------------

export function clamp(graph: SceneGraph): ClampResult {
  const reports: ClampReport[] = []
  let current: SceneGraph = structuredClone(graph)

  const shotsResult = clampShots(current)
  current = shotsResult.graph
  if (shotsResult.report) reports.push(shotsResult.report)

  const actorsResult = clampActors(current)
  current = actorsResult.graph
  if (actorsResult.report) reports.push(actorsResult.report)

  const propsResult = clampProps(current)
  current = propsResult.graph
  if (propsResult.report) reports.push(propsResult.report)

  const durationResult = clampDuration(current)
  current = durationResult.graph
  if (durationResult.report) reports.push(durationResult.report)

  return { graph: current, reports }
}
