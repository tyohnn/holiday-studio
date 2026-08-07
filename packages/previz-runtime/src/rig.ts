/**
 * Capsule-rig proportions and `JointPose` (`docs/architecture/03-runtime.md` §2).
 *
 * No skinned mesh / bone animation — previz's job is camera, blocking and
 * timing, not appearance, so the body is a fixed set of primitives sized
 * off `actor.heightM` (default 1.7). This module is pure: it only computes
 * numbers, never touches three.js.
 */

/**
 * Relative body-part sizes as a fraction of `heightM` (§2's table).
 * `length` is the capsule's cylindrical segment length (excluding the two
 * hemisphere caps, matching three.js's `CapsuleGeometry(radius, length)`).
 */
export const RIG_PROPORTIONS = {
  head: { radius: 0.065 },
  torso: { length: 0.28, radius: 0.1 },
  pelvis: { length: 0.1, radius: 0.09 },
  upperArm: { length: 0.16, radius: 0.035 },
  lowerArm: { length: 0.15, radius: 0.03 },
  thigh: { length: 0.23, radius: 0.05 },
  shin: { length: 0.22, radius: 0.04 },
} as const

export type RigDimensions = {
  head: { radiusM: number }
  torso: { lengthM: number; radiusM: number }
  pelvis: { lengthM: number; radiusM: number }
  upperArm: { lengthM: number; radiusM: number }
  lowerArm: { lengthM: number; radiusM: number }
  thigh: { lengthM: number; radiusM: number }
  shin: { lengthM: number; radiusM: number }
}

/** Resolves §2's relative table into absolute meters for a given `heightM`. */
export function computeRigDimensions(heightM: number): RigDimensions {
  return {
    head: { radiusM: RIG_PROPORTIONS.head.radius * heightM },
    torso: {
      lengthM: RIG_PROPORTIONS.torso.length * heightM,
      radiusM: RIG_PROPORTIONS.torso.radius * heightM,
    },
    pelvis: {
      lengthM: RIG_PROPORTIONS.pelvis.length * heightM,
      radiusM: RIG_PROPORTIONS.pelvis.radius * heightM,
    },
    upperArm: {
      lengthM: RIG_PROPORTIONS.upperArm.length * heightM,
      radiusM: RIG_PROPORTIONS.upperArm.radius * heightM,
    },
    lowerArm: {
      lengthM: RIG_PROPORTIONS.lowerArm.length * heightM,
      radiusM: RIG_PROPORTIONS.lowerArm.radius * heightM,
    },
    thigh: {
      lengthM: RIG_PROPORTIONS.thigh.length * heightM,
      radiusM: RIG_PROPORTIONS.thigh.radius * heightM,
    },
    shin: {
      lengthM: RIG_PROPORTIONS.shin.length * heightM,
      radiusM: RIG_PROPORTIONS.shin.radius * heightM,
    },
  }
}

/**
 * `hipY` at a natural standing pose: thigh + shin length (§2's table gives
 * 0.23h + 0.22h = 0.45h). Not one of the doc's explicit formulas — the doc
 * only pins down `sit`'s hip height (0.26h) — but it has to be *something*
 * for idle/walk/look_at/point, and "leg length" is the only proportion the
 * rig table actually gives us to derive it from.
 */
export const STANDING_HIP_HEIGHT_RATIO =
  RIG_PROPORTIONS.thigh.length + RIG_PROPORTIONS.shin.length

/** §3 "sit": `hipY`을 앉은 높이(0.26h ...)로 내리고. */
export const SIT_HIP_HEIGHT_RATIO = 0.26

/**
 * Eye/aim height as a fraction of `heightM`, used by `look_at`/`point` to
 * find where an actor's head is, and where on another actor to aim at.
 * Mirrors `@previz/scene-graph`'s `camera.ts` `ACTOR_LOOK_HEIGHT_RATIO`
 * (0.9) so a camera framed on an actor and an actor looking at that same
 * actor agree on "eye level" — not itself one of §2/§3's formulas, so
 * flagged here as a deliberate consistency choice.
 */
export const ACTOR_LOOK_HEIGHT_RATIO = 0.9

/** A small natural resting bend so arms don't render arrow-straight at rest. Not spec'd; an implementation choice. */
export const REST_ELBOW_BEND_RAD = 0.15

export type LimbPose = { shoulderPitch: number; shoulderYaw: number; elbow: number }
export type LegPose = { hip: number; knee: number }

/**
 * §2's `JointPose`, plus `spineYaw`. §3's `look_at` rule says head-yaw
 * overflow past ±70° is handed to `spineYaw` ("초과분을 spineYaw로
 * 넘긴다"), but §2's `JointPose` type does not declare that field — a gap
 * between the two sections of the doc. `spineYaw` is added here so the
 * overflow has somewhere deterministic to go; see the implementation
 * report for the flag.
 */
export type JointPose = {
  hipY: number
  spinePitch: number
  spineYaw: number
  headYaw: number
  headPitch: number
  armL: LimbPose
  armR: LimbPose
  legL: LegPose
  legR: LegPose
}

/** The neutral standing pose all actions are layered on top of. */
export function restJointPose(heightM: number): JointPose {
  return {
    hipY: STANDING_HIP_HEIGHT_RATIO * heightM,
    spinePitch: 0,
    spineYaw: 0,
    headYaw: 0,
    headPitch: 0,
    armL: { shoulderPitch: 0, shoulderYaw: 0, elbow: REST_ELBOW_BEND_RAD },
    armR: { shoulderPitch: 0, shoulderYaw: 0, elbow: REST_ELBOW_BEND_RAD },
    legL: { hip: 0, knee: 0 },
    legR: { hip: 0, knee: 0 },
  }
}

/** Shallow/one-level-deep merge of an action's partial pose onto the rest pose. */
export function mergeJointPose(base: JointPose, partial: Partial<JointPose>): JointPose {
  return {
    hipY: partial.hipY ?? base.hipY,
    spinePitch: partial.spinePitch ?? base.spinePitch,
    spineYaw: partial.spineYaw ?? base.spineYaw,
    headYaw: partial.headYaw ?? base.headYaw,
    headPitch: partial.headPitch ?? base.headPitch,
    armL: { ...base.armL, ...partial.armL },
    armR: { ...base.armR, ...partial.armR },
    legL: { ...base.legL, ...partial.legL },
    legR: { ...base.legR, ...partial.legR },
  }
}

/** Linear-interpolates every field of two fully-resolved `JointPose`s (used by the beat-boundary crossfade). */
export function lerpJointPose(a: JointPose, b: JointPose, t: number): JointPose {
  const lerp = (x: number, y: number): number => x + (y - x) * t
  return {
    hipY: lerp(a.hipY, b.hipY),
    spinePitch: lerp(a.spinePitch, b.spinePitch),
    spineYaw: lerp(a.spineYaw, b.spineYaw),
    headYaw: lerp(a.headYaw, b.headYaw),
    headPitch: lerp(a.headPitch, b.headPitch),
    armL: {
      shoulderPitch: lerp(a.armL.shoulderPitch, b.armL.shoulderPitch),
      shoulderYaw: lerp(a.armL.shoulderYaw, b.armL.shoulderYaw),
      elbow: lerp(a.armL.elbow, b.armL.elbow),
    },
    armR: {
      shoulderPitch: lerp(a.armR.shoulderPitch, b.armR.shoulderPitch),
      shoulderYaw: lerp(a.armR.shoulderYaw, b.armR.shoulderYaw),
      elbow: lerp(a.armR.elbow, b.armR.elbow),
    },
    legL: { hip: lerp(a.legL.hip, b.legL.hip), knee: lerp(a.legL.knee, b.legL.knee) },
    legR: { hip: lerp(a.legR.hip, b.legR.hip), knee: lerp(a.legR.knee, b.legR.knee) },
  }
}
