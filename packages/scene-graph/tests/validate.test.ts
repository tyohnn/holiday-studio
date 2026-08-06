import { describe, expect, it } from "vitest"
import { alleyEncounter } from "../fixtures/index.js"
import type { InvariantId, ReasonCode } from "../src/validate.js"
import { validate } from "../src/validate.js"
import type { SceneGraph } from "../src/schema.js"

function base(): SceneGraph {
  return structuredClone(alleyEncounter)
}

function expectIssue(
  graph: unknown,
  invariant: InvariantId,
  code?: ReasonCode
) {
  const result = validate(graph)
  expect(result.valid).toBe(false)
  if (result.valid) return
  const match = result.issues.find((issue) => issue.invariant === invariant)
  expect(
    match,
    `expected an issue for ${invariant}, got: ${JSON.stringify(result.issues, null, 2)}`
  ).toBeDefined()
  if (code && match) {
    expect(match.code).toBe(code)
  }
}

describe("validate — invariants", () => {
  it("01-scene-graph §0 · a valid graph validates clean", () => {
    const result = validate(base())
    expect(result.valid).toBe(true)
  })

  it("I-1 · aspect must be exactly 9:16", () => {
    const graph = base()
    const bad = { ...graph, meta: { ...graph.meta, aspect: "16:9" } }
    expectIssue(bad, "I-1", "validation_failed")
  })

  it("I-1 · fps must be exactly 24", () => {
    const graph = base()
    const bad = { ...graph, meta: { ...graph.meta, fps: 30 } }
    expectIssue(bad, "I-1", "validation_failed")
  })

  it("I-2 · totalDurationSec must be within [5, 15]", () => {
    const graph = base()
    const bad = { ...graph, meta: { ...graph.meta, totalDurationSec: 20 } }
    expectIssue(bad, "I-2", "validation_failed")
  })

  it("I-3 · shots.length must be within [1, 3]", () => {
    const graph = base()
    const bad = { ...graph, shots: [...graph.shots, graph.shots[0]] }
    expectIssue(bad, "I-3", "validation_failed")
  })

  it("I-4 · actors.length must be within [1, 2]", () => {
    const graph = base()
    const bad = { ...graph, actors: [...graph.actors, graph.actors[0]] }
    expectIssue(bad, "I-4", "validation_failed")
  })

  it("I-5 · props.length must be within [0, 5]", () => {
    const graph = base()
    const sixProps = [
      ...graph.props,
      ...graph.props,
      ...graph.props,
      ...graph.props,
    ].slice(0, 6)
    const bad = { ...graph, props: sixProps }
    expectIssue(bad, "I-5", "validation_failed")
  })

  it("I-6 · shots must be contiguous and cover [0, totalDurationSec]", () => {
    const graph = base()
    const shots = graph.shots.slice()
    const secondShot = shots[1]
    if (!secondShot) throw new Error("fixture missing shots[1]")
    shots[1] = { ...secondShot, startSec: secondShot.startSec + 1 }
    const bad = { ...graph, shots }
    expectIssue(bad, "I-6", "validation_failed")
  })

  it("I-7 · a beat must lie within its shot's time span", () => {
    const graph = base()
    const shots = graph.shots.slice()
    const firstShot = shots[0]
    if (!firstShot) throw new Error("fixture missing shots[0]")
    const beats = firstShot.beats.slice()
    const firstBeat = beats[0]
    if (!firstBeat) throw new Error("fixture missing shots[0].beats[0]")
    // Push the beat's end well past the shot's end instead of its start
    // before 0 — startSec has its own zod-level >= 0 bound (that's a
    // different, schema-stage failure), so this keeps the violation
    // squarely a stage-2 I-7 concern.
    beats[0] = { ...firstBeat, durationSec: firstBeat.durationSec + 50 }
    shots[0] = { ...firstShot, beats }
    const bad = { ...graph, shots }
    expectIssue(bad, "I-7", "validation_failed")
  })

  it("I-8 · beats belonging to the same actor may not overlap in time", () => {
    const graph = base()
    const shots = graph.shots.slice()
    const firstShot = shots[0]
    const secondShot = shots[1]
    if (!firstShot || !secondShot) throw new Error("fixture missing shots")
    // actor_a has a beat in shot_1 [0,3). Add a second actor_a beat in
    // shot_2 that starts before shot_1's beat ends.
    shots[1] = {
      ...secondShot,
      beats: [
        ...secondShot.beats,
        {
          id: "beat_overlap",
          actorId: "actor_a" as const,
          action: "idle" as const,
          startSec: 1,
          durationSec: 1,
          params: { action: "idle" as const },
        },
      ],
    }
    const bad = { ...graph, shots }
    expectIssue(bad, "I-8", "validation_failed")
  })

  it("I-9 · action must be one of the 5 supported values", () => {
    const graph = base()
    const firstShot = graph.shots[0]
    const firstBeat = firstShot?.beats[0]
    if (!firstShot || !firstBeat)
      throw new Error("fixture missing shots[0].beats[0]")
    // Declared as `unknown[]` so the invalid `action` literal isn't checked
    // against the `Beat` discriminated union — the whole point of this
    // test is to feed `validate()` a shape TS wouldn't let us construct
    // as a real `Beat`.
    const badBeats: unknown[] = firstShot.beats.map((b, i) =>
      i === 0 ? { ...b, action: "jump", params: { action: "jump" } } : b
    )
    const badShots: unknown[] = graph.shots.map((s, i) =>
      i === 0 ? { ...s, beats: badBeats } : s
    )
    const bad = { ...graph, shots: badShots }
    expectIssue(bad, "I-9", "unsupported_action")
  })

  it("I-10 · actorId/propId/target.ref must resolve to a real node", () => {
    const graph = base()
    // A dangling beat.actorId is impossible under the ActorId enum (only
    // actor_a/actor_b exist) — exercise I-10 via a dangling *target*
    // reference instead, which can name an arbitrary prop id.
    const badTargetShots = graph.shots.map((shot, shotIndex) =>
      shotIndex === 0
        ? {
            ...shot,
            beats: shot.beats.map((b, beatIndex) =>
              beatIndex === 0
                ? {
                    ...b,
                    action: "point" as const,
                    params: {
                      action: "point" as const,
                      target: {
                        kind: "prop" as const,
                        ref: "prop_does_not_exist",
                      },
                    },
                  }
                : b
            ),
          }
        : shot
    )
    const bad = { ...graph, shots: badTargetShots }
    expectIssue(bad, "I-10", "dangling_reference")
  })

  it("I-11 · colorTag.key must be unique across actors", () => {
    const graph = base()
    const actors = graph.actors.slice()
    const first = actors[0]
    const second = actors[1]
    if (!first || !second) throw new Error("fixture missing 2 actors")
    actors[1] = { ...second, colorTag: { ...first.colorTag } }
    const bad = { ...graph, actors }
    expectIssue(bad, "I-11", "validation_failed")
  })

  it("I-12 · coordinates must be finite and within |x|,|z| <= 20, 0 <= y <= 10", () => {
    const graph = base()
    const actors = graph.actors.slice()
    const first = actors[0]
    if (!first) throw new Error("fixture missing actors[0]")
    actors[0] = {
      ...first,
      start: { ...first.start, position: [25, 0, 0] },
    }
    const bad = { ...graph, actors }
    expectIssue(bad, "I-12", "validation_failed")
  })

  it("I-12 · y must be within [0, 10]", () => {
    const graph = base()
    const props = graph.props.slice()
    const first = props[0]
    if (!first) throw new Error("fixture missing props[0]")
    props[0] = { ...first, position: [0, 15, 0] }
    const bad = { ...graph, props }
    expectIssue(bad, "I-12", "validation_failed")
  })

  it("01-scene-graph §0 · validate never throws on garbage input", () => {
    expect(() => validate(null)).not.toThrow()
    expect(() => validate(undefined)).not.toThrow()
    expect(() => validate("not a graph")).not.toThrow()
    expect(() => validate({})).not.toThrow()
    const result = validate({ nope: true })
    expect(result.valid).toBe(false)
  })
})
