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

import { shotIndexAtTime, shotLocalTime } from "./shot-lookup"
import { evaluateCamera, type CameraFrame } from "./camera"
import type { JointPose } from "./rig"
import { evaluateActorFrame, type Action } from "./timeline"

export type { JointPose } from "./rig"
export type { Action } from "./timeline"
export type { CameraFrame } from "./camera"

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

// Boundary semantics live in `shot-lookup.ts` so the Studio timeline reads the
// exact same scan (F-PS-004: cursor, 현재 샷, 3D frame must stay in sync).
function findShotAt(shots: SceneGraph["shots"], t: number): { shot: Shot; shotIndex: number; shotLocalT: number } {
  const shotIndex = shotIndexAtTime(shots, t)
  const shot = shots[shotIndex]
  if (shot === undefined) {
    throw new Error("evaluate: scene graph has no shots")
  }
  return { shot, shotIndex, shotLocalT: shotLocalTime(shot, t) }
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
