/**
 * Applies one actor's `ActorFrame` (from `evaluate()`) to a three.js
 * capsule rig. This file only *applies* — every angle/position it reads
 * off `frame.joints`/`frame.root` was already computed by the pure layer
 * (`rig.ts`, `actions/*`, `timeline.ts`); nothing here decides a pose.
 *
 * §2's `JointPose` names each joint's angles ("shoulderPitch",
 * "headYaw", ...) but never pins down which local axis each one rotates
 * around — that's a rendering decision, not a pose decision, so it's made
 * here, once, consistently:
 *   - `*Pitch` / `hip` / `knee` / `spinePitch` -> local X (forward/back).
 *   - `*Yaw` / `spineYaw` -> local Y for the head/spine (turning), local Z
 *     for the shoulders (raising a straight-hanging arm out sideways).
 * Limbs hang from their pivot along -Y (three.js's default capsule is
 * centered on its own origin), so every limb mesh is offset by
 * `-length / 2` inside its pivot group.
 *
 * §2: "전신을 actor.colorTag.hex로 칠하고, 머리 위에 actor.label을
 * 빌보드 텍스트로 띄운다. 색과 라벨을 항상 함께 렌더한다" (F-PS-006) —
 * the color and the "A"/"B" billboard are both always rendered together.
 */

import { useMemo } from "react"
import { Billboard, Text } from "@react-three/drei"
import type { Actor } from "@previz/scene-graph"
import { computeRigDimensions, type RigDimensions } from "../rig.js"
import type { ActorFrame } from "../evaluate.js"

export type ActorRigProps = { actor: Actor; frame: ActorFrame }

type LimbProps = { lengthM: number; radiusM: number; color: string }

/** A capsule hanging from its parent pivot's origin along -Y. */
function HangingLimb({ lengthM, radiusM, color }: LimbProps) {
  return (
    <mesh position={[0, -lengthM / 2, 0]} castShadow>
      <capsuleGeometry args={[radiusM, Math.max(lengthM - 2 * radiusM, 0.001), 4, 8]} />
      <meshStandardMaterial color={color} />
    </mesh>
  )
}

/** A capsule rising from its parent pivot's origin along +Y (the torso, on top of the pelvis). */
function RisingLimb({ lengthM, radiusM, color }: LimbProps) {
  return (
    <mesh position={[0, lengthM / 2, 0]} castShadow>
      <capsuleGeometry args={[radiusM, Math.max(lengthM - 2 * radiusM, 0.001), 4, 8]} />
      <meshStandardMaterial color={color} />
    </mesh>
  )
}

function ArmChain({
  side,
  dims,
  color,
  torsoLengthM,
  torsoRadiusM,
  pose,
}: {
  side: "L" | "R"
  dims: RigDimensions
  color: string
  torsoLengthM: number
  torsoRadiusM: number
  pose: ActorFrame["joints"]["armL"]
}) {
  const sign = side === "L" ? -1 : 1
  const shoulderX = sign * (torsoRadiusM + dims.upperArm.radiusM)
  return (
    <group
      position={[shoulderX, torsoLengthM * 0.85, 0]}
      rotation={[pose.shoulderPitch, 0, pose.shoulderYaw]}
    >
      <HangingLimb lengthM={dims.upperArm.lengthM} radiusM={dims.upperArm.radiusM} color={color} />
      <group position={[0, -dims.upperArm.lengthM, 0]} rotation={[pose.elbow, 0, 0]}>
        <HangingLimb lengthM={dims.lowerArm.lengthM} radiusM={dims.lowerArm.radiusM} color={color} />
      </group>
    </group>
  )
}

function LegChain({
  side,
  dims,
  color,
  pelvisLengthM,
  pelvisRadiusM,
  pose,
}: {
  side: "L" | "R"
  dims: RigDimensions
  color: string
  pelvisLengthM: number
  pelvisRadiusM: number
  pose: ActorFrame["joints"]["legL"]
}) {
  const sign = side === "L" ? -1 : 1
  const hipX = sign * pelvisRadiusM * 0.6
  return (
    <group position={[hipX, -pelvisLengthM / 2, 0]} rotation={[pose.hip, 0, 0]}>
      <HangingLimb lengthM={dims.thigh.lengthM} radiusM={dims.thigh.radiusM} color={color} />
      <group position={[0, -dims.thigh.lengthM, 0]} rotation={[pose.knee, 0, 0]}>
        <HangingLimb lengthM={dims.shin.lengthM} radiusM={dims.shin.radiusM} color={color} />
      </group>
    </group>
  )
}

export function ActorRig({ actor, frame }: ActorRigProps) {
  const dims = useMemo(() => computeRigDimensions(actor.heightM), [actor.heightM])
  const color = actor.colorTag.hex
  const { joints, root } = frame

  return (
    <group position={[root.position[0], root.position[1], root.position[2]]} rotation={[0, root.rotationY, 0]}>
      <group position={[0, joints.hipY, 0]}>
        <mesh castShadow>
          <capsuleGeometry
            args={[dims.pelvis.radiusM, Math.max(dims.pelvis.lengthM - 2 * dims.pelvis.radiusM, 0.001), 4, 8]}
          />
          <meshStandardMaterial color={color} />
        </mesh>

        <LegChain
          side="L"
          dims={dims}
          color={color}
          pelvisLengthM={dims.pelvis.lengthM}
          pelvisRadiusM={dims.pelvis.radiusM}
          pose={joints.legL}
        />
        <LegChain
          side="R"
          dims={dims}
          color={color}
          pelvisLengthM={dims.pelvis.lengthM}
          pelvisRadiusM={dims.pelvis.radiusM}
          pose={joints.legR}
        />

        <group position={[0, dims.pelvis.lengthM / 2, 0]} rotation={[joints.spinePitch, joints.spineYaw, 0]}>
          <RisingLimb lengthM={dims.torso.lengthM} radiusM={dims.torso.radiusM} color={color} />

          <ArmChain
            side="L"
            dims={dims}
            color={color}
            torsoLengthM={dims.torso.lengthM}
            torsoRadiusM={dims.torso.radiusM}
            pose={joints.armL}
          />
          <ArmChain
            side="R"
            dims={dims}
            color={color}
            torsoLengthM={dims.torso.lengthM}
            torsoRadiusM={dims.torso.radiusM}
            pose={joints.armR}
          />

          <group
            position={[0, dims.torso.lengthM + dims.head.radiusM, 0]}
            rotation={[joints.headPitch, joints.headYaw, 0]}
          >
            <mesh castShadow>
              <sphereGeometry args={[dims.head.radiusM, 16, 12]} />
              <meshStandardMaterial color={color} />
            </mesh>
          </group>

          {/* F-PS-006: color alone never carries identity — the "A"/"B" label always renders alongside it. */}
          <Billboard position={[0, dims.torso.lengthM + dims.head.radiusM * 3, 0]}>
            <Text fontSize={dims.head.radiusM * 2.2} color="#ffffff" outlineWidth={0.01} outlineColor="#000000">
              {actor.label}
            </Text>
          </Billboard>
        </group>
      </group>
    </group>
  )
}
