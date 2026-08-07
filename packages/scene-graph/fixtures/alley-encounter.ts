/**
 * Fixture: `alley-encounter` — the representative v0.1 scenario (§7).
 * 2 actors, 3 shots, camera movement. A woman in a red coat and a man with
 * an umbrella cross paths in a rainy alley.
 *
 * Camera numerics are computed via `resolveCamera` rather than hand-typed,
 * so this fixture also doubles as a smoke test that camera resolution and
 * the schema agree with each other.
 *
 * Built in two passes, matching `materialize()`'s pipeline (§2's ordering
 * constraint): first every shot's beats are assembled with their final
 * *absolute* `startSec` (actor_a walks across shots 1-2, arriving before
 * shot 3), then `resolveCamera` is called per shot against the *complete*
 * graph — only then can it read a moving actor's position at the correct
 * pose time instead of their stale scene-start pose.
 */

import { resolveCamera } from "../src/camera"
import {
  COLOR_TAGS,
  SCENE_GRAPH_VERSION,
  type Actor,
  type CameraPose,
  type Prop,
  type SceneGraph,
  type Shot,
} from "../src/schema"

const actors: Actor[] = [
  {
    id: "actor_a",
    name: "빨간 코트 여자",
    label: "A",
    colorTag: { key: "red", hex: COLOR_TAGS.red },
    heightM: 1.65,
    start: { position: [-1.5, 0, -4], rotationY: 0 },
  },
  {
    id: "actor_b",
    name: "우산 쓴 남자",
    label: "B",
    colorTag: { key: "blue", hex: COLOR_TAGS.blue },
    heightM: 1.8,
    start: { position: [1.5, 0, 3], rotationY: Math.PI },
  },
]

const props: Prop[] = [
  {
    id: "prop_lamp",
    name: "가로등",
    kind: "cylinder",
    size: [0.15, 3, 0.15],
    position: [3, 0, 0],
    rotationY: 0,
    color: "#1A1A1A",
  },
  {
    id: "prop_puddle",
    name: "물웅덩이",
    kind: "plane",
    size: [1.5, 1, 1],
    position: [0, 0, 1],
    rotationY: 0,
    color: "#12314F",
  },
]

const graphSkeleton: SceneGraph = {
  schemaVersion: SCENE_GRAPH_VERSION,
  id: "fixture-alley-encounter",
  meta: {
    title: "골목에서의 조우",
    sourcePrompt:
      "비 오는 골목에서 두 사람이 우연히 마주친다. 여자는 조심스럽게 다가가고, 남자는 그녀를 바라본다.",
    aspect: "9:16",
    fps: 24,
    totalDurationSec: 9,
    mood: "긴장감, 비 오는 밤",
  },
  environment: {
    preset: "exterior",
    ground: { size: 12, color: "#2B2F36" },
    lighting: {
      ambient: 0.25,
      key: { intensity: 0.9, azimuthDeg: 200, elevationDeg: 40 },
    },
  },
  actors,
  props,
  shots: [],
}

// Pass 1: beats with final absolute startSec, camera pose left as a
// placeholder (overwritten in pass 2, below).
const PLACEHOLDER_CAMERA_POSE: CameraPose = { position: [0, 0, 0], lookAt: [0, 0, 0], fovDeg: 45 }

const shotsWithBeats: Shot[] = [
  {
    id: "shot_1",
    index: 0,
    startSec: 0,
    durationSec: 3,
    camera: {
      framing: "wide",
      subject: { kind: "actor", ref: "actor_a" },
      move: "dolly_in",
      easing: "ease_in_out",
      start: PLACEHOLDER_CAMERA_POSE,
    },
    beats: [
      {
        id: "beat_1",
        actorId: "actor_a",
        action: "walk",
        startSec: 0,
        durationSec: 3,
        params: { action: "walk", to: [-1.5, 0, -1], speedMps: 1.0 },
      },
      {
        id: "beat_2",
        actorId: "actor_b",
        action: "idle",
        startSec: 0,
        durationSec: 3,
        params: { action: "idle" },
      },
    ],
  },
  {
    id: "shot_2",
    index: 1,
    startSec: 3,
    durationSec: 3,
    camera: {
      framing: "medium",
      subject: { kind: "actor", ref: "actor_b" },
      move: "static",
      easing: "linear",
      start: PLACEHOLDER_CAMERA_POSE,
    },
    beats: [
      {
        id: "beat_3",
        actorId: "actor_b",
        action: "look_at",
        startSec: 3,
        durationSec: 3,
        params: {
          action: "look_at",
          target: { kind: "actor", ref: "actor_a" },
        },
      },
      {
        id: "beat_4",
        actorId: "actor_a",
        action: "walk",
        startSec: 3,
        durationSec: 2,
        params: { action: "walk", to: [-0.5, 0, 0], speedMps: 0.7 },
      },
    ],
  },
  {
    id: "shot_3",
    index: 2,
    startSec: 6,
    durationSec: 3,
    camera: {
      framing: "close",
      subject: { kind: "actor", ref: "actor_a" },
      move: "handheld",
      easing: "ease_in_out",
      start: PLACEHOLDER_CAMERA_POSE,
    },
    beats: [
      {
        id: "beat_5",
        actorId: "actor_a",
        action: "point",
        startSec: 6,
        durationSec: 1.5,
        params: { action: "point", target: { kind: "prop", ref: "prop_lamp" } },
      },
      {
        id: "beat_6",
        actorId: "actor_b",
        action: "look_at",
        startSec: 6,
        durationSec: 3,
        params: {
          action: "look_at",
          target: { kind: "actor", ref: "actor_a" },
        },
      },
      {
        id: "beat_7",
        actorId: "actor_a",
        action: "idle",
        startSec: 7.5,
        durationSec: 1.5,
        params: { action: "idle" },
      },
    ],
  },
]

const graphWithBeats: SceneGraph = { ...graphSkeleton, shots: shotsWithBeats }

// Pass 2: resolve each shot's camera numerics against the *complete* graph
// (every beat's absolute time is already final), so an actor subject's
// position is read at the correct instant per shot/move (§2's table).
const shots: Shot[] = graphWithBeats.shots.map((shot) => {
  const numerics = resolveCamera(
    { framing: shot.camera.framing, move: shot.camera.move, subject: shot.camera.subject },
    graphWithBeats,
    { startSec: shot.startSec, durationSec: shot.durationSec }
  )
  return { ...shot, camera: { ...shot.camera, start: numerics.start, end: numerics.end } }
})

export const alleyEncounter: SceneGraph = {
  ...graphSkeleton,
  shots,
}
