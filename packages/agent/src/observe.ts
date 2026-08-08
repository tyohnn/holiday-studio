/**
 * Observation tools (`04-agent.md` §2).
 *
 * `plan_scene` and `revise_scene` are *action* tools: they emit a draft or an
 * ops batch and deterministic code applies it. Neither can see the result.
 * That blindness is what let the v0.1 camera defect through — a shot framing
 * nothing but background satisfied every structural check, because no check
 * asked "does this show the subject?".
 *
 * The fix is not finer-grained action tools. Splitting `PatchOp` into fifteen
 * separate tools would have produced exactly the same bug (each op still
 * "succeeds"), while losing the three properties the single-batch design buys:
 * atomic rollback, structural patch minimality, and one model round-trip
 * inside the P50 90s budget. What was missing is a way to *look*.
 *
 * So the loop becomes: propose ops -> apply -> observe -> correct. These two
 * tools are the observe step, and they are what makes `WorkflowAgent`'s
 * agentic loop worth its cost here — before them it had a single step and
 * nothing to converge on.
 *
 * Both are pure and model-free: no network, no clock, no randomness (D-04),
 * so they cost a step but not a model call, and they are fully testable in
 * the default CI layer without an API key.
 */

import { tool, type Tool } from "ai"
import { z } from "zod"
import {
  describeGraphFraming,
  describeShotFraming,
  SceneGraphSchema,
  type CameraOffset,
  type GraphFramingReport,
  type SceneGraph,
  type ShotFramingReport,
} from "@previz/scene-graph"

// ---------------------------------------------------------------------------
// inspect_scene
// ---------------------------------------------------------------------------

export type InspectedActor = {
  id: string
  name: string
  /** The A/B badge the UI shows — the label a user is most likely to say out loud. */
  label: string
  position: [number, number, number]
  rotationY: number
}

export type InspectedProp = {
  id: string
  kind: string
  position: [number, number, number]
}

export type InspectedShot = {
  id: string
  index: number
  startSec: number
  durationSec: number
  framing: string
  move: string
  /** Who/what the camera is framing, as a readable ref (`actor:actor_a`). */
  subject: string
  beatCount: number
  /**
   * Present only when this shot's camera has been manually adjusted
   * (`camera.offset`). The agent needs to see this to reason about why a pose
   * isn't simply the framing table's default — and to avoid "correcting" a
   * deliberate human adjustment back to the derived pose.
   */
  manualOffset?: CameraOffset
}

export type SceneInspection = {
  title: string
  totalDurationSec: number
  environmentPreset: string
  actors: InspectedActor[]
  props: InspectedProp[]
  shots: InspectedShot[]
}

function describeRef(ref: SceneGraph["shots"][number]["camera"]["subject"]): string {
  if (ref.kind === "point") {
    return `point:[${ref.at.map((n) => n.toFixed(2)).join(", ")}]`
  }
  return `${ref.kind}:${ref.ref}`
}

/**
 * A compact, id-bearing summary of the current scene.
 *
 * `revise_scene` already receives the full graph JSON as prompt context, so
 * this is not how the model learns the scene exists. It is for the *loop*:
 * after applying a patch, re-reading a 20-line summary is far cheaper than
 * re-serializing the whole graph, and it keeps the ids the model must target
 * front-and-center instead of buried in numeric pose data it should never be
 * computing with anyway (§1).
 */
export function inspectScene(graph: SceneGraph): SceneInspection {
  return {
    title: graph.meta.title,
    totalDurationSec: graph.meta.totalDurationSec,
    environmentPreset: graph.environment.preset,
    actors: graph.actors.map((actor) => ({
      id: actor.id,
      name: actor.name,
      label: actor.label,
      position: actor.start.position,
      rotationY: actor.start.rotationY,
    })),
    props: graph.props.map((prop) => ({
      id: prop.id,
      kind: prop.kind,
      position: prop.position,
    })),
    shots: graph.shots.map((shot) => ({
      id: shot.id,
      index: shot.index,
      startSec: shot.startSec,
      durationSec: shot.durationSec,
      framing: shot.camera.framing,
      move: shot.camera.move,
      subject: describeRef(shot.camera.subject),
      beatCount: shot.beats.length,
      ...(shot.camera.offset ? { manualOffset: shot.camera.offset } : {}),
    })),
  }
}

// ---------------------------------------------------------------------------
// check_framing
// ---------------------------------------------------------------------------

export type FramingCheck =
  | { kind: "shot"; report: ShotFramingReport }
  | { kind: "graph"; report: GraphFramingReport }

/**
 * Answers "does this shot actually show its subject, and at what size?".
 *
 * Note what this can and cannot catch. Frustum containment (`framed`) is
 * structurally true for any pose `resolveCamera` produced, because `lookAt`
 * *is* the subject — so it is a regression guard against the v0.1 defect
 * class (a pose aimed at where the subject used to be), not a detector of
 * ordinary user error. The signal the agent acts on day to day is
 * `start.fit`: `cropped` when an edit pulled in so far the subject no longer
 * fits, `tiny` when it pushed out so far the subject is a speck.
 */
export function checkFraming(graph: SceneGraph, shotId?: string): FramingCheck {
  if (shotId === undefined) {
    return { kind: "graph", report: describeGraphFraming(graph) }
  }
  return { kind: "shot", report: describeShotFraming(graph, shotId) }
}

// ---------------------------------------------------------------------------
// `ai` SDK tools
// ---------------------------------------------------------------------------

/** See `plan-scene.ts`'s `planSceneTool` for the `'use step'` rationale. */
export const inspectSceneTool: Tool<{ graph: SceneGraph }, SceneInspection> = tool({
  description:
    "Summarize the current previz scene: actor/prop/shot ids, timing, camera intent per shot, " +
    "and whether a shot's camera has been manually adjusted. Use this to re-read the scene " +
    "after applying a patch, instead of re-serializing the whole graph.",
  inputSchema: z.object({ graph: SceneGraphSchema }),
  execute: async ({ graph }) => {
    "use step"
    return inspectScene(graph)
  },
})

export const checkFramingTool: Tool<
  { graph: SceneGraph; shotId?: string },
  FramingCheck
> = tool({
  description:
    "Check whether a shot's camera actually frames its subject, and how much of the frame the " +
    "subject fills (cropped / tight / balanced / small / tiny). Call this after a camera or " +
    "blocking edit to verify the shot is still readable. Omit shotId to check every shot.",
  inputSchema: z.object({
    graph: SceneGraphSchema,
    shotId: z.string().min(1).optional(),
  }),
  execute: async ({ graph, shotId }) => {
    "use step"
    return checkFraming(graph, shotId)
  },
})
