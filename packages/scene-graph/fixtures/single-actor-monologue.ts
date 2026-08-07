/**
 * Fixture: `single-actor-monologue` — the minimal valid case (§7). 1 actor,
 * 1 shot, static camera, no props, duration at the 5s lower bound (I-2).
 *
 * No `walk` beats here, so the two-pass construction `alley-encounter` uses
 * to satisfy §2's camera-resolution ordering constraint collapses to a
 * single resolveCamera call — the actor never moves, so its position at
 * the shot's midpoint (the `static`-move sample time) is just
 * `actor.start.position` either way. Still passes the full graph +
 * `ShotTiming` to `resolveCamera`, matching the current `resolveCamera`
 * signature.
 */

import { resolveCamera } from "../src/camera"
import {
  COLOR_TAGS,
  SCENE_GRAPH_VERSION,
  type Actor,
  type CameraPose,
  type SceneGraph,
  type Shot,
} from "../src/schema"

const actors: Actor[] = [
  {
    id: "actor_a",
    name: "혼잣말하는 남자",
    label: "A",
    colorTag: { key: "amber", hex: COLOR_TAGS.amber },
    heightM: 1.72,
    start: { position: [0, 0, 0], rotationY: 0 },
  },
]

const graphSkeleton: SceneGraph = {
  schemaVersion: SCENE_GRAPH_VERSION,
  id: "fixture-single-actor-monologue",
  meta: {
    title: "혼잣말",
    sourcePrompt: "한 남자가 텅 빈 방에서 혼자 중얼거린다.",
    aspect: "9:16",
    fps: 24,
    totalDurationSec: 5,
    mood: "고요함",
  },
  environment: {
    preset: "interior",
    ground: { size: 6, color: "#3A3A3A" },
    lighting: {
      ambient: 0.4,
      key: { intensity: 0.6, azimuthDeg: 45, elevationDeg: 60 },
    },
  },
  actors,
  props: [],
  shots: [],
}

const PLACEHOLDER_CAMERA_POSE: CameraPose = { position: [0, 0, 0], lookAt: [0, 0, 0], fovDeg: 45 }

const shotsWithBeats: Shot[] = [
  {
    id: "shot_1",
    index: 0,
    startSec: 0,
    durationSec: 5,
    camera: {
      framing: "medium",
      subject: { kind: "actor", ref: "actor_a" },
      move: "static",
      easing: "linear",
      start: PLACEHOLDER_CAMERA_POSE,
    },
    beats: [
      {
        id: "beat_1",
        actorId: "actor_a",
        action: "idle",
        startSec: 0,
        durationSec: 5,
        params: { action: "idle" },
      },
    ],
  },
]

const graphWithBeats: SceneGraph = { ...graphSkeleton, shots: shotsWithBeats }

const shots: Shot[] = graphWithBeats.shots.map((shot) => {
  const numerics = resolveCamera(
    { framing: shot.camera.framing, move: shot.camera.move, subject: shot.camera.subject },
    graphWithBeats,
    { startSec: shot.startSec, durationSec: shot.durationSec }
  )
  return { ...shot, camera: { ...shot.camera, start: numerics.start, end: numerics.end } }
})

export const singleActorMonologue: SceneGraph = {
  ...graphSkeleton,
  shots,
}
