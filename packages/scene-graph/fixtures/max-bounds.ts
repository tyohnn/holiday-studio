/**
 * Fixture: `max-bounds` — an upper-bound stress case (§7). 2 actors, 3
 * shots, 5 props, 15s total. Deliberately sits at (or right at the edge
 * of) every numbered-invariant upper bound plus a couple of §2's
 * comment-only bounds, to prove the *inclusive* side of each bound is
 * accepted:
 *   - actors.length = 2 (I-4), shots.length = 3 (I-3), props.length = 5 (I-5)
 *   - meta.totalDurationSec = 15 (I-2)
 *   - `prop_5.position` sits at exactly `[20, 10, -20]` (I-12: |x|,|z| = 20, y = 10)
 *   - a `look_at` target point sits at exactly `[-20, 0, 20]` (I-12, opposite corner)
 *   - actor_a.heightM = 2.1 (§2 upper bound, not one of the 12)
 *   - shot_3's camera.start/end.fovDeg = 75 (§2 upper bound, not one of the 12)
 *
 * Built in two passes (see `alley-encounter`'s header): beats get their
 * final absolute `startSec` first, then `resolveCamera` runs against the
 * complete graph, per §2's ordering constraint.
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
    name: "키 큰 배우",
    label: "A",
    colorTag: { key: "green", hex: COLOR_TAGS.green },
    heightM: 2.1,
    start: { position: [-5, 0, -5], rotationY: 0 },
  },
  {
    id: "actor_b",
    name: "작은 배우",
    label: "B",
    colorTag: { key: "violet", hex: COLOR_TAGS.violet },
    heightM: 1.4,
    start: { position: [5, 0, 5], rotationY: Math.PI },
  },
]

const props: Prop[] = [
  {
    id: "prop_1",
    name: "상자",
    kind: "box",
    size: [1, 1, 1],
    position: [0, 0, 0],
    rotationY: 0,
    color: "#8A8A8A",
  },
  {
    id: "prop_2",
    name: "기둥",
    kind: "cylinder",
    size: [0.3, 1.5, 0.3],
    position: [2, 0, 2],
    rotationY: 0,
    color: "#5B5B5B",
  },
  {
    id: "prop_3",
    name: "구슬",
    kind: "sphere",
    size: [0.5, 0.5, 0.5],
    position: [-2, 0, -2],
    rotationY: 0,
    color: "#C4C4C4",
  },
  {
    id: "prop_4",
    name: "바닥판",
    kind: "plane",
    size: [2, 1, 2],
    position: [4, 0, -3],
    rotationY: 0,
    color: "#333333",
  },
  {
    id: "prop_5",
    name: "구석 상자",
    kind: "box",
    // Exactly at the I-12 upper bound corner: |x| = 20, y = 10, |z| = 20.
    size: [0.5, 0.5, 0.5],
    position: [20, 10, -20],
    rotationY: 0,
    color: "#101010",
  },
]

const graphSkeleton: SceneGraph = {
  schemaVersion: SCENE_GRAPH_VERSION,
  id: "fixture-max-bounds",
  meta: {
    title: "상한 스트레스 테스트",
    sourcePrompt: "배우 둘, 소품 다섯, 15초짜리 장면으로 모든 상한을 시험한다.",
    aspect: "9:16",
    fps: 24,
    totalDurationSec: 15,
    mood: "테스트",
  },
  environment: {
    preset: "abstract",
    ground: { size: 45, color: "#111111" },
    lighting: {
      ambient: 0.5,
      key: { intensity: 1, azimuthDeg: 120, elevationDeg: 50 },
    },
  },
  actors,
  props,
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
        durationSec: 5,
        params: { action: "walk", to: [-3, 0, -3], speedMps: 0.6 },
      },
      {
        id: "beat_2",
        actorId: "actor_b",
        action: "idle",
        startSec: 0,
        durationSec: 5,
        params: { action: "idle" },
      },
    ],
  },
  {
    id: "shot_2",
    index: 1,
    startSec: 5,
    durationSec: 5,
    camera: {
      framing: "medium",
      subject: { kind: "actor", ref: "actor_b" },
      move: "orbit",
      easing: "linear",
      start: PLACEHOLDER_CAMERA_POSE,
    },
    beats: [
      {
        id: "beat_3",
        actorId: "actor_b",
        action: "look_at",
        startSec: 5,
        durationSec: 5,
        params: {
          action: "look_at",
          target: { kind: "actor", ref: "actor_a" },
        },
      },
      {
        id: "beat_4",
        actorId: "actor_a",
        action: "point",
        startSec: 5,
        durationSec: 2.5,
        params: { action: "point", target: { kind: "prop", ref: "prop_1" } },
      },
      {
        id: "beat_5",
        actorId: "actor_a",
        action: "idle",
        startSec: 7.5,
        durationSec: 2.5,
        params: { action: "idle" },
      },
    ],
  },
  {
    id: "shot_3",
    index: 2,
    startSec: 10,
    durationSec: 5,
    camera: {
      framing: "high",
      subject: { kind: "prop", ref: "prop_5" },
      move: "pan",
      easing: "ease_in_out",
      start: PLACEHOLDER_CAMERA_POSE,
    },
    beats: [
      {
        id: "beat_6",
        actorId: "actor_a",
        action: "sit",
        startSec: 10,
        durationSec: 5,
        params: { action: "sit" },
      },
      {
        id: "beat_7",
        actorId: "actor_b",
        action: "look_at",
        startSec: 10,
        durationSec: 5,
        // Opposite corner from prop_5: |x| = 20, y = 0, |z| = 20.
        params: {
          action: "look_at",
          target: { kind: "point", at: [-20, 0, 20] },
        },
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
  if (shot.id === "shot_3") {
    // fovDeg overridden to the §2 upper bound (75) — resolveCamera's "high"
    // framing normally uses 50; this fixture wants a boundary sample too.
    // Position/lookAt are still resolveCamera's real output.
    return {
      ...shot,
      camera: {
        ...shot.camera,
        start: { ...numerics.start, fovDeg: 75 },
        end: numerics.end ? { ...numerics.end, fovDeg: 75 } : undefined,
      },
    }
  }
  return { ...shot, camera: { ...shot.camera, start: numerics.start, end: numerics.end } }
})

export const maxBounds: SceneGraph = {
  ...graphSkeleton,
  shots,
}
