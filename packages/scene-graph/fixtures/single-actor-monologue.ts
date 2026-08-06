/**
 * Fixture: `single-actor-monologue` — the minimal valid case (§7). 1 actor,
 * 1 shot, static camera, no props, duration at the 5s lower bound (I-2).
 */

import { resolveCamera } from "../src/camera.js"
import {
  COLOR_TAGS,
  SCENE_GRAPH_VERSION,
  type Actor,
  type SceneGraph,
  type Shot,
} from "../src/schema.js"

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

const graphForCameraResolution: SceneGraph = {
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

const shot1Camera = resolveCamera(
  {
    framing: "medium",
    move: "static",
    subject: { kind: "actor", ref: "actor_a" },
  },
  graphForCameraResolution
)

const shots: Shot[] = [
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
      start: shot1Camera.start,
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

export const singleActorMonologue: SceneGraph = {
  ...graphForCameraResolution,
  shots,
}
