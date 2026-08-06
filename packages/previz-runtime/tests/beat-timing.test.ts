import { describe, expect, it } from "vitest"
import { alleyEncounter, singleActorMonologue } from "@previz/scene-graph/fixtures"
import { evaluate } from "../src/evaluate.js"
import { CROSSFADE_SEC } from "../src/timeline.js"

describe("F-PS-003 · beat 타이밍 — beat 시작/끝에서 activeAction이 그래프와 일치한다", () => {
  it("F-PS-003 · alley-encounter actor_a: beat_1 (walk) is active at its startSec and stays active through its end", () => {
    // actor_a: beat_1 walk [0,3)
    const atStart = evaluate(alleyEncounter, 0)
    expect(atStart.actors.actor_a.activeAction).toBe("walk")
    expect(atStart.actors.actor_a.actionProgress).toBeCloseTo(0, 10)

    // Just before beat_1 ends, still walk with progress near 1.
    const justBefore = evaluate(alleyEncounter, 3 - 1e-6)
    expect(justBefore.actors.actor_a.activeAction).toBe("walk")
    expect(justBefore.actors.actor_a.actionProgress).toBeGreaterThan(0.99)
  })

  it("F-PS-003 · alley-encounter actor_b: look_at beat starts exactly at t=3 with actionProgress=0", () => {
    // actor_b: beat_2 idle [0,3), beat_3 look_at [3,6)
    const beforeBoundary = evaluate(alleyEncounter, 3 - 1e-6)
    expect(beforeBoundary.actors.actor_b.activeAction).toBe("idle")

    const atBoundary = evaluate(alleyEncounter, 3)
    expect(atBoundary.actors.actor_b.activeAction).toBe("look_at")
    expect(atBoundary.actors.actor_b.actionProgress).toBeCloseTo(0, 10)
  })

  it("F-PS-003 · alley-encounter actor_a: beat_5 (point, 1.5s) hands off to beat_7 (idle) at t=7.5", () => {
    // beat_5 point [6,7.5), beat_7 idle [7.5,9)
    const justBeforeHandoff = evaluate(alleyEncounter, 7.5 - 1e-6)
    expect(justBeforeHandoff.actors.actor_a.activeAction).toBe("point")

    const atHandoff = evaluate(alleyEncounter, 7.5)
    expect(atHandoff.actors.actor_a.activeAction).toBe("idle")
    expect(atHandoff.actors.actor_a.actionProgress).toBeCloseTo(0, 10)
  })

  it("F-PS-003 · single-actor-monologue: the sole idle beat spans the whole clip", () => {
    const start = evaluate(singleActorMonologue, 0)
    const middle = evaluate(singleActorMonologue, singleActorMonologue.meta.totalDurationSec / 2)
    const end = evaluate(singleActorMonologue, singleActorMonologue.meta.totalDurationSec)
    expect(start.actors.actor_a.activeAction).toBe("idle")
    expect(middle.actors.actor_a.activeAction).toBe("idle")
    expect(end.actors.actor_a.activeAction).toBe("idle")
  })

  it("F-PS-003 · a gap with no beats resolves to idle (§3: \"beat가 없는 구간은 idle\")", () => {
    // actor_b has no beat covering [3+durationSec_shot2's beat_4's actor_a... use actor_a in shot_2:
    // beat_4 (actor_a walk) covers [3,5), leaving [5,6) with no actor_a beat before shot_3's beat_5 starts at 6.
    const inGap = evaluate(alleyEncounter, 5.5)
    expect(inGap.actors.actor_a.activeAction).toBe("idle")
  })

  it(`F-PS-003 · the ${CROSSFADE_SEC}s crossfade window after a beat boundary still reports the *new* segment's activeAction`, () => {
    // Crossfade blends joint angles, not which action is "active" — activeAction always names the segment governing `t`.
    const withinCrossfade = evaluate(alleyEncounter, 3 + CROSSFADE_SEC / 2)
    expect(withinCrossfade.actors.actor_b.activeAction).toBe("look_at")
  })
})
