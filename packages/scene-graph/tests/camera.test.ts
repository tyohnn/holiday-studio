import { describe, expect, it } from "vitest"
import { alleyEncounter } from "../fixtures/index"
import { resolveCamera, type CameraIntent, type ShotTiming } from "../src/camera"

describe("resolveCamera", () => {
  // Arbitrary, valid timing shared by the tests below that don't care about
  // *which* shot they're resolving for — alley-encounter's own shots are
  // used verbatim where the timing matters (e.g. subject motion).
  const timing: ShotTiming = { startSec: 0, durationSec: 3 }

  const intents: CameraIntent[] = [
    {
      framing: "wide",
      move: "static",
      subject: { kind: "actor", ref: "actor_a" },
    },
    {
      framing: "medium",
      move: "dolly_in",
      subject: { kind: "actor", ref: "actor_b" },
    },
    {
      framing: "close",
      move: "dolly_out",
      subject: { kind: "actor", ref: "actor_a" },
    },
    {
      framing: "over_shoulder",
      move: "pan",
      subject: { kind: "actor", ref: "actor_b" },
    },
    {
      framing: "low",
      move: "orbit",
      subject: { kind: "actor", ref: "actor_a" },
    },
    {
      framing: "high",
      move: "handheld",
      subject: { kind: "actor", ref: "actor_b" },
    },
    {
      framing: "medium",
      move: "static",
      subject: { kind: "prop", ref: "prop_lamp" },
    },
    {
      framing: "medium",
      move: "static",
      subject: { kind: "point", at: [1, 2, 3] },
    },
  ]

  for (const intent of intents) {
    it(`01-scene-graph §3 · resolveCamera is deterministic for ${intent.framing}/${intent.move}/${intent.subject.kind}`, () => {
      const a = resolveCamera(intent, alleyEncounter, timing)
      const b = resolveCamera(intent, alleyEncounter, timing)
      expect(a).toEqual(b)
    })
  }

  it("01-scene-graph §2 · static moves have no end pose", () => {
    const result = resolveCamera(
      {
        framing: "medium",
        move: "static",
        subject: { kind: "actor", ref: "actor_a" },
      },
      alleyEncounter,
      timing
    )
    expect(result.end).toBeUndefined()
  })

  it("01-scene-graph §2 · non-static moves always have an end pose", () => {
    for (const move of [
      "dolly_in",
      "dolly_out",
      "pan",
      "orbit",
      "handheld",
    ] as const) {
      const result = resolveCamera(
        { framing: "medium", move, subject: { kind: "actor", ref: "actor_a" } },
        alleyEncounter,
        timing
      )
      expect(result.end).toBeDefined()
    }
  })

  it("01-scene-graph §2 · fovDeg stays within the documented [20, 75] bound for every framing", () => {
    const framings = [
      "wide",
      "medium",
      "close",
      "over_shoulder",
      "low",
      "high",
    ] as const
    for (const framing of framings) {
      const result = resolveCamera(
        { framing, move: "static", subject: { kind: "actor", ref: "actor_a" } },
        alleyEncounter,
        timing
      )
      expect(result.start.fovDeg).toBeGreaterThanOrEqual(20)
      expect(result.start.fovDeg).toBeLessThanOrEqual(75)
    }
  })

  it("01-scene-graph §3 · resolveCamera does not mutate the input graph", () => {
    const snapshot = structuredClone(alleyEncounter)
    resolveCamera(
      {
        framing: "close",
        move: "dolly_in",
        subject: { kind: "actor", ref: "actor_a" },
      },
      alleyEncounter,
      timing
    )
    expect(alleyEncounter).toEqual(snapshot)
  })
})
