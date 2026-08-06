import { describe, expect, it } from "vitest"
import { clamp } from "../src/clamp.js"
import type {
  Actor,
  Beat,
  Camera,
  Environment,
  Meta,
  Prop,
  SceneGraph,
  Shot,
} from "../src/schema.js"

const meta: Meta = {
  title: "clamp test",
  sourcePrompt: "clamp test prompt",
  aspect: "9:16",
  fps: 24,
  totalDurationSec: 8,
  mood: undefined,
}

const environment: Environment = {
  preset: "abstract",
  ground: { size: 10, color: "#222222" },
  lighting: {
    ambient: 0.3,
    key: { intensity: 0.8, azimuthDeg: 0, elevationDeg: 45 },
  },
}

function actor(
  id: "actor_a" | "actor_b",
  position: [number, number, number] = [0, 0, 0]
): Actor {
  return {
    id,
    name: id,
    label: id === "actor_a" ? "A" : "B",
    colorTag: { key: id === "actor_a" ? "red" : "blue", hex: "#FF0000" },
    heightM: 1.7,
    start: { position, rotationY: 0 },
  }
}

function camera(subjectRef: "actor_a" | "actor_b" = "actor_a"): Camera {
  return {
    framing: "medium",
    subject: { kind: "actor", ref: subjectRef },
    move: "static",
    easing: "linear",
    start: { position: [0, 1.6, 3], lookAt: [0, 1.5, 0], fovDeg: 45 },
  }
}

function shot(
  id: string,
  startSec: number,
  durationSec: number,
  beats: Beat[] = []
): Shot {
  return { id, index: 0, startSec, durationSec, camera: camera(), beats }
}

function graph(overrides: Partial<SceneGraph>): SceneGraph {
  return {
    schemaVersion: "0.1",
    id: "clamp-test",
    meta,
    environment,
    actors: [actor("actor_a")],
    props: [],
    shots: [shot("shot_1", 0, 8)],
    ...overrides,
  }
}

describe("clamp", () => {
  it("01-scene-graph §0 · shots: merges the trailing shots down to 3", () => {
    const input = graph({
      shots: [
        shot("shot_1", 0, 2),
        shot("shot_2", 2, 2),
        shot("shot_3", 4, 2),
        shot("shot_4", 6, 2),
      ],
    })

    const { graph: result, reports } = clamp(input)

    expect(result.shots).toHaveLength(3)
    const report = reports.find((r) => r.rule === "shots_merged")
    expect(report).toBeDefined()
    expect(report?.before).toBe(4)
    expect(report?.after).toBe(3)
    expect(report?.humanMessage.length).toBeGreaterThan(0)
  })

  it("01-scene-graph §0 · shots: a graph already within bounds is left untouched", () => {
    const input = graph({ shots: [shot("shot_1", 0, 8)] })
    const { graph: result, reports } = clamp(input)
    expect(result.shots).toHaveLength(1)
    expect(reports.find((r) => r.rule === "shots_merged")).toBeUndefined()
  })

  it("01-scene-graph §0 · actors: drops the least-involved actor down to 2 and repoints dangling refs", () => {
    const busyBeat = (id: string, startSec: number): Beat => ({
      id,
      actorId: "actor_b",
      action: "idle",
      startSec,
      durationSec: 1,
      params: { action: "idle" },
    })

    const input = graph({
      // 3 array entries; ActorId only has 2 possible values ("actor_a" |
      // "actor_b"), so the 3rd entry necessarily duplicates one of them —
      // see clamp.ts's header comment on why "3+ actors" only arises this
      // way in a structurally well-typed graph.
      actors: [
        actor("actor_a"), // 0 beats -> least involved, should be dropped
        actor("actor_b"),
        actor("actor_b"),
      ],
      shots: [
        {
          ...shot("shot_1", 0, 2, [
            busyBeat("beat_1", 0),
            busyBeat("beat_2", 1),
          ]),
          camera: camera("actor_a"), // dangling once actor_a is dropped
        },
      ],
    })

    const { graph: result, reports } = clamp(input)

    expect(result.actors).toHaveLength(2)
    expect(result.actors.every((a) => a.id === "actor_b")).toBe(true)
    // The camera subject pointed at the dropped actor — clamp must repoint it.
    expect(result.shots[0]?.camera.subject).toEqual({
      kind: "actor",
      ref: "actor_b",
    })

    const report = reports.find((r) => r.rule === "actors_dropped")
    expect(report).toBeDefined()
    expect(report?.before).toBe(3)
    expect(report?.after).toBe(2)
    expect(report?.humanMessage.length).toBeGreaterThan(0)
  })

  it("01-scene-graph §0 · props: drops the farthest-from-subject props down to 5", () => {
    const prop = (id: string, x: number): Prop => ({
      id,
      name: id,
      kind: "box",
      size: [1, 1, 1],
      position: [x, 0, 0],
      rotationY: 0,
      color: "#00FF00",
    })

    const beatPointingAtFarProp: Beat = {
      id: "beat_point",
      actorId: "actor_a",
      action: "point",
      startSec: 0,
      durationSec: 1,
      params: { action: "point", target: { kind: "prop", ref: "prop_far" } },
    }

    const input = graph({
      actors: [actor("actor_a", [0, 0, 0])],
      props: [
        prop("prop_1", 1),
        prop("prop_2", 2),
        prop("prop_3", 3),
        prop("prop_4", 4),
        prop("prop_5", 5),
        prop("prop_far", 100),
      ],
      shots: [
        {
          ...shot("shot_1", 0, 2, [beatPointingAtFarProp]),
          camera: camera("actor_a"),
        },
      ],
    })

    const { graph: result, reports } = clamp(input)

    expect(result.props).toHaveLength(5)
    expect(result.props.some((p) => p.id === "prop_far")).toBe(false)

    // The dangling target ref must be repointed to a "point" at the
    // removed prop's last known position, not left dangling.
    const beat = result.shots[0]?.beats[0]
    expect(beat?.params).toEqual({
      action: "point",
      target: { kind: "point", at: [100, 0, 0] },
    })

    const report = reports.find((r) => r.rule === "props_dropped")
    expect(report).toBeDefined()
    expect(report?.before).toBe(6)
    expect(report?.after).toBe(5)
    expect(report?.humanMessage.length).toBeGreaterThan(0)
  })

  it("01-scene-graph §0 · duration: scales shots down proportionally when over 15s", () => {
    const input = graph({
      meta: { ...meta, totalDurationSec: 20 },
      shots: [shot("shot_1", 0, 10), shot("shot_2", 10, 10)],
    })

    const { graph: result, reports } = clamp(input)

    expect(result.meta.totalDurationSec).toBe(15)
    expect(result.shots[0]?.durationSec).toBeCloseTo(7.5)
    expect(result.shots[1]?.durationSec).toBeCloseTo(7.5)
    expect(result.shots[1]?.startSec).toBeCloseTo(7.5)

    const report = reports.find((r) => r.rule === "duration_scaled")
    expect(report).toBeDefined()
    expect(report?.before).toBe(20)
    expect(report?.after).toBe(15)
    expect(report?.humanMessage.length).toBeGreaterThan(0)
  })

  it("01-scene-graph §0 · duration: scales shots up proportionally when under 5s", () => {
    const input = graph({
      meta: { ...meta, totalDurationSec: 3 },
      shots: [shot("shot_1", 0, 3)],
    })

    const { graph: result, reports } = clamp(input)

    expect(result.meta.totalDurationSec).toBe(5)
    expect(result.shots[0]?.durationSec).toBeCloseTo(5)

    const report = reports.find((r) => r.rule === "duration_scaled")
    expect(report).toBeDefined()
    expect(report?.before).toBe(3)
    expect(report?.after).toBe(5)
  })

  it("01-scene-graph §0 · clamp does not mutate the input graph", () => {
    const input = graph({
      shots: [
        shot("shot_1", 0, 2),
        shot("shot_2", 2, 2),
        shot("shot_3", 4, 2),
        shot("shot_4", 6, 2),
      ],
    })
    const snapshot = structuredClone(input)
    clamp(input)
    expect(input).toEqual(snapshot)
  })
})
