/**
 * §1's core contract:
 *
 *   evaluate(graph: SceneGraph, t: number): FrameState
 *
 * Pure. Same `(graph, t)` always yields a deep-equal `FrameState`; never
 * reads `Math.random()`/`Date.now()`/`performance.now()`; never mutates
 * `graph` (F-PS-003's data rule). This is the one function the tests in
 * `tests/` call directly — no React, no three.js, no WebGL context.
 */

import type { ActorId, SceneGraph, Shot, Vec3 } from "@previz/scene-graph"
import { evaluateCamera, type CameraFrame } from "./camera.js"
import type { JointPose } from "./rig.js"
import { evaluateActorFrame, type Action } from "./timeline.js"

export type { JointPose } from "./rig.js"
export type { Action } from "./timeline.js"
export type { CameraFrame } from "./camera.js"

export type ActorFrame = {
  root: { position: Vec3; rotationY: number }
  joints: JointPose
  activeAction: Action
  actionProgress: number
}

export type FrameState = {
  t: number
  shotIndex: number
  shotLocalT: number
  camera: CameraFrame
  actors: Record<ActorId, ActorFrame>
}

export type EvaluateOptions = {
  /** §4: "prefers-reduced-motion이면 노이즈 진폭을 0으로 만든다." Defaults to `false`. */
  reducedMotion?: boolean
}

function findShotAt(shots: SceneGraph["shots"], t: number): { shot: Shot; shotIndex: number; shotLocalT: number } {
  for (const [index, shot] of shots.entries()) {
    const end = shot.startSec + shot.durationSec
    const isLast = index === shots.length - 1
    // Half-open interval per shot ([start, end)) except the very last shot,
    // whose end is inclusive so `t === meta.totalDurationSec` still lands
    // "in range" (§8: "마지막 프레임(t === duration)이 범위를 벗어나지
    // 않는다") instead of falling off the end of every shot.
    if (t < end || (isLast && t <= end)) {
      const shotLocalT = Math.min(Math.max(t - shot.startSec, 0), shot.durationSec)
      return { shot, shotIndex: shot.index, shotLocalT }
    }
  }
  const lastShot = shots[shots.length - 1]
  if (lastShot === undefined) {
    throw new Error("evaluate: scene graph has no shots")
  }
  return { shot: lastShot, shotIndex: lastShot.index, shotLocalT: lastShot.durationSec }
}

export function evaluate(graph: SceneGraph, t: number, options: EvaluateOptions = {}): FrameState {
  const reducedMotion = options.reducedMotion ?? false
  const totalDurationSec = graph.meta.totalDurationSec
  const clampedT = Math.min(Math.max(t, 0), totalDurationSec)

  const { shot, shotIndex, shotLocalT } = findShotAt(graph.shots, clampedT)
  const camera = evaluateCamera(shot, shotLocalT, graph.id, { reducedMotion })

  const actors = {} as Record<ActorId, ActorFrame>
  for (const actor of graph.actors) {
    actors[actor.id] = evaluateActorFrame(actor, graph, clampedT)
  }

  return { t: clampedT, shotIndex, shotLocalT, camera, actors }
}
