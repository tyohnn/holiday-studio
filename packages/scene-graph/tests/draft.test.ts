import { describe, expect, it } from "vitest"
import { SceneDraftSchema } from "../src/draft.js"

function minimalDraft() {
  return {
    meta: { title: "테스트 장면" },
    environment: { preset: "abstract" as const },
    actors: [{ name: "주인공", groundPosition: [0, 0] as [number, number] }],
    props: [],
    shots: [
      {
        durationSec: 5,
        camera: {
          framing: "medium" as const,
          move: "static" as const,
          subject: { kind: "actor" as const, ref: 0 },
        },
        beats: [],
      },
    ],
  }
}

describe("SceneDraftSchema", () => {
  it("04-agent §1 · meta carries only title/mood, not totalDurationSec/aspect/fps", () => {
    const draft = minimalDraft()
    const parsed = SceneDraftSchema.safeParse(draft)
    expect(parsed.success).toBe(true)
    // The type itself must not admit these fields — a compile-time check
    // that a runtime test can only approximate by checking they're absent
    // from a round-tripped parse.
    if (parsed.success) {
      expect(parsed.data.meta).toEqual({ title: "테스트 장면" })
      expect("totalDurationSec" in parsed.data.meta).toBe(false)
      expect("aspect" in parsed.data.meta).toBe(false)
      expect("fps" in parsed.data.meta).toBe(false)
    }
  })

  it("01-scene-graph §0 · actors is open-length: more than 2 actors parses cleanly", () => {
    const draft = minimalDraft()
    const fourActors = {
      ...draft,
      actors: [
        { name: "A", groundPosition: [0, 0] as [number, number] },
        { name: "B", groundPosition: [1, 0] as [number, number] },
        { name: "C", groundPosition: [2, 0] as [number, number] },
        { name: "D", groundPosition: [3, 0] as [number, number] },
      ],
    }
    const parsed = SceneDraftSchema.safeParse(fourActors)
    expect(parsed.success).toBe(true)
  })

  it("01-scene-graph §0 · props is open-length: more than 5 props parses cleanly", () => {
    const draft = minimalDraft()
    const sixProps = Array.from({ length: 6 }, (_, i) => ({
      name: `prop_${i}`,
      kind: "box" as const,
      size: [1, 1, 1] as [number, number, number],
      groundPosition: [i, 0] as [number, number],
    }))
    const parsed = SceneDraftSchema.safeParse({ ...draft, props: sixProps })
    expect(parsed.success).toBe(true)
  })

  it("01-scene-graph §0 · shots is open-length: more than 3 shots parses cleanly", () => {
    const draft = minimalDraft()
    const fourShots = Array.from({ length: 4 }, () => draft.shots[0])
    const parsed = SceneDraftSchema.safeParse({ ...draft, shots: fourShots })
    expect(parsed.success).toBe(true)
  })

  it("04-agent §1 · a beat carries actorRef/action/params/order, not startSec/durationSec", () => {
    const draft = minimalDraft()
    const withBeat = {
      ...draft,
      shots: [
        {
          ...draft.shots[0],
          beats: [
            {
              actorRef: 0,
              action: "idle" as const,
              params: { action: "idle" as const },
              order: 0,
            },
          ],
        },
      ],
    }
    const parsed = SceneDraftSchema.safeParse(withBeat)
    expect(parsed.success).toBe(true)
    if (parsed.success) {
      const beat = parsed.data.shots[0]?.beats[0]
      expect(beat).toBeDefined()
      expect(beat && "startSec" in beat).toBe(false)
      expect(beat && "durationSec" in beat).toBe(false)
    }
  })

  it("04-agent §1 · actorRef/subject may be a draft index or a name", () => {
    const draft = minimalDraft()
    const firstShot = draft.shots[0]
    if (!firstShot) throw new Error("minimalDraft missing shots[0]")
    const byName = {
      ...draft,
      shots: [
        {
          ...firstShot,
          camera: { ...firstShot.camera, subject: { kind: "actor" as const, ref: "주인공" } },
          beats: [
            {
              actorRef: "주인공",
              action: "idle" as const,
              params: { action: "idle" as const },
              order: 0,
            },
          ],
        },
      ],
    }
    expect(SceneDraftSchema.safeParse(byName).success).toBe(true)
  })

  it("01-scene-graph §2 · rejects a beat whose action disagrees with params.action", () => {
    const draft = minimalDraft()
    const bad = {
      ...draft,
      shots: [
        {
          ...draft.shots[0],
          beats: [
            {
              actorRef: 0,
              action: "idle" as const,
              // Deliberately mismatched vs. `action` above — only zod's
              // superRefine (not TS, since this literal isn't contextually
              // typed against DraftBeatSchema) is expected to catch this.
              params: { action: "walk" as const, to: [0, 0] as [number, number] },
              order: 0,
            },
          ],
        },
      ],
    }
    expect(SceneDraftSchema.safeParse(bad).success).toBe(false)
  })

  it("I-12 · groundPosition rejects coordinates outside the |x|,|z| <= 20 bound", () => {
    const draft = minimalDraft()
    const bad = {
      ...draft,
      actors: [{ name: "주인공", groundPosition: [25, 0] as [number, number] }],
    }
    expect(SceneDraftSchema.safeParse(bad).success).toBe(false)
  })

  it("I-4 · actors must have at least 1 entry", () => {
    const draft = minimalDraft()
    expect(SceneDraftSchema.safeParse({ ...draft, actors: [] }).success).toBe(false)
  })

  it("I-3 · shots must have at least 1 entry", () => {
    const draft = minimalDraft()
    expect(SceneDraftSchema.safeParse({ ...draft, shots: [] }).success).toBe(false)
  })
})
