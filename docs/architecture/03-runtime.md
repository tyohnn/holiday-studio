# Previz Runtime 설계 v0.1

구현: `packages/previz-runtime`.
관련 스펙: `F-PS-003` (runtime), `F-PS-004` (timeline & playback), `F-PS-006` (actor id & color tags), `F-PS-008` (export).
관련 결정: [`D-02`, `D-04`](./00-decisions.md), 계약: [`01-scene-graph.md`](./01-scene-graph.md).

---

## 1. 핵심 계약

```ts
evaluate(graph: SceneGraph, t: number): FrameState
```

**순수 함수다.** 같은 `(graph, t)`면 언제나 같은 `FrameState`. 이전 프레임에 의존하지 않는다.

```ts
type FrameState = {
  t: number;
  shotIndex: number;
  shotLocalT: number;
  camera: { position: Vec3; lookAt: Vec3; fovDeg: number };
  actors: Record<ActorId, ActorFrame>;   // 해석된 포즈
};

type ActorFrame = {
  root: { position: Vec3; rotationY: number };
  joints: JointPose;      // 아래 리그
  activeAction: Action;
  actionProgress: number; // 0..1
};
```

React 컴포넌트는 `evaluate`의 **소비자**일 뿐이다. R3F 없이도 `evaluate`를 테스트할 수 있어야 하고, 실제로 스냅샷 테스트는 그렇게 한다.

**금지 사항**

- `Math.random()`, `Date.now()`, `performance.now()`를 `evaluate` 안에서 호출하지 않는다.
- `useFrame`의 `delta` 누적으로 상태를 만들지 않는다. 시계는 바깥에서 주입한다.
- 런타임이 `graph`를 변형하지 않는다 (F-PS-003 데이터 규칙).

시계는 두 종류다. **재생 시계**(`requestAnimationFrame`, 벽시계 기반)와 **캡처 시계**(`t = frame / fps`, D-02). `evaluate`는 둘을 구분하지 않는다 — 그래서 프리뷰와 export가 같은 프레임을 낸다.

---

## 2. 휴머노이드 리그

스킨드 메시·본 애니메이션을 쓰지 않는다. 프리미티브 조합의 **캡슐 리그**다. 이유: previz의 목적은 외형이 아니라 카메라·블로킹·타이밍이고 (PRD 문제 정의), 결정론과 로드 시간이 외형보다 중요하다.

비율은 `actor.heightM`(기본 1.7) 기준 상대값으로 계산한다.

| 파트 | 형태 | 크기 (h = heightM) |
| --- | --- | --- |
| head | sphere | r = 0.065h |
| torso | capsule | 길이 0.28h, r = 0.10h |
| pelvis | capsule | 길이 0.10h, r = 0.09h |
| upperArm ×2 | capsule | 길이 0.16h, r = 0.035h |
| lowerArm ×2 | capsule | 길이 0.15h, r = 0.030h |
| thigh ×2 | capsule | 길이 0.23h, r = 0.050h |
| shin ×2 | capsule | 길이 0.22h, r = 0.040h |

```ts
type JointPose = {
  hipY: number;          // 지면 기준 골반 높이
  spinePitch: number;    // 상체 앞뒤 기울기 (rad)
  spineYaw: number;      // 상체 좌우 회전 — headYaw 초과분을 받는다 (§3 look_at)
  headYaw: number; headPitch: number;
  armL: { shoulderPitch: number; shoulderYaw: number; elbow: number };
  armR: { shoulderPitch: number; shoulderYaw: number; elbow: number };
  legL: { hip: number; knee: number };
  legR: { hip: number; knee: number };
};
```

전신을 `actor.colorTag.hex`로 칠하고, 머리 위에 `actor.label`("A"/"B")을 **빌보드 텍스트**로 띄운다. 색과 라벨을 항상 함께 렌더한다 — 색만으로 의미를 전달하지 않는다 (F-PS-006, PRD 접근성).

---

## 3. 동작 5종의 절차적 정의

각 동작은 `(beat, localT01, actor, graph) → Partial<JointPose> & rootDelta`인 순수 함수다. `localT01`은 beat 안의 정규화 진행도.

| action | 정의 |
| --- | --- |
| `idle` | 호흡: `spinePitch = 0.02·sin(2π·localT·0.25·D)`. 무게중심 좌우 미세 이동. 루트 이동 없음. |
| `walk` | `출발점 → params.to` 선형 보간. 보폭 **주파수**(Hz) = `speedMps / 0.75`. 다리 각도 = `0.5·sin(2π·phase)`, 팔은 역위상. 진행 방향으로 `rotationY` 정렬. 도착 후 잔여 시간은 `idle`. `speedMps` 기본값 1.0. |
| `look_at` | 타깃 월드 좌표로 `headYaw`/`headPitch`를 `ease_in_out`으로 회전. `headYaw`가 ±70°를 넘으면 초과분을 `spineYaw`로 넘긴다. |
| `point` | 타깃 쪽 팔의 `shoulderPitch/Yaw`를 타깃 방향으로 올리고 `elbow → 0`. 0→피크 40%, 유지 40%, 복귀 20%. `look_at`도 암묵 적용. |
| `sit` | `hipY`를 앉은 높이(0.26h 또는 `params.target` 소품 상단)로 내리고 `legHip ≈ -90°`, `knee ≈ 90°`. 진입 30%는 보간. |

**합성 규칙** — 한 배우의 beat는 시간상 겹치지 않는다 (I-8). beat 경계에서는 **0.2초 크로스페이드**로 `JointPose`를 보간해 튀는 것을 막는다. 크로스페이드도 `t`의 함수이므로 결정론이 유지된다. beat가 없는 구간은 `idle`.

**`walk`의 출발점은 `actor.start`가 아니다.** 두 번째 `walk` beat의 출발점은 앞선 walk가 데려다 놓은 위치다. 따라서 루트 위치는 `t` 이전의 모든 walk beat를 순서대로 누적해 계산한다 — 이것도 `t`의 순수 함수이며 프레임 누적이 아니다. `actor.start`를 무조건 출발점으로 쓰면 두 번 걷는 순간 배우가 순간이동한다.

**소품 앵커는 바닥 기준이다.** `prop.position`은 중심이 아니라 지면 접점으로 해석한다. 중심으로 잡으면 높이 3m 가로등이 절반 묻힌다.

---

## 4. 카메라

샷의 `camera.start`/`camera.end`(수치)를 그대로 쓴다. 런타임은 `framing`/`move` 같은 **의도를 재해석하지 않는다** — 해석은 `@previz/scene-graph`의 `resolveCamera`가 이미 끝냈다. 런타임이 재해석하면 두 개의 진실이 생긴다.

- `move === "static"`이면 `start` 고정.
- 아니면 `shotLocalT / shot.durationSec`에 `easing`을 적용해 `start → end` 보간. `orbit`은 위치를 `subject` 중심 호(arc)로 보간, 나머지는 선형.
- `handheld`는 `graph.id` 시드 PRNG 기반 저주파 노이즈. 시드가 고정이므로 결정론 유지. **`prefers-reduced-motion`이면 노이즈 진폭을 0으로 만든다.**
- 샷 전환은 하드 컷. 샷 사이 카메라 보간 없음.

프레임은 9:16 고정. 캔버스가 그 비율이 아니면 **레터박스**로 맞춘다 — export와 프리뷰의 구도가 달라지면 안 된다.

---

## 5. 렌더 계층

```
@previz/previz-runtime
├─ evaluate.ts        // 순수. React·three 의존 없음. 테스트 대상.
├─ rig.ts             // 리그 비율, JointPose 계산
├─ actions/           // 동작 5종 순수 함수
├─ camera.ts          // FrameState의 카메라 보간
└─ react/             // R3F 바인딩 — evaluate 결과를 three 객체에 적용만 한다
   ├─ PrevizCanvas.tsx
   ├─ ActorRig.tsx
   ├─ PropMesh.tsx
   └─ usePlaybackClock.ts
```

`evaluate.ts`와 `react/`의 경계가 이 패키지의 핵심이다. 계산이 `react/`로 새면 결정론·테스트·export가 동시에 무너진다.

---

## 6. Export 경로 (D-02)

```
for (let f = 0; f < ceil(totalDurationSec * fps); f++) {
  const t = f / fps;
  applyFrame(evaluate(graph, t));   // 같은 함수, 실시간 아님
  renderer.render(scene, camera);   // 동기 렌더
  encoder.encode(new VideoFrame(canvas, { timestamp: f * 1e6 / fps }));
}
```

실시간 재생을 녹화하지 않는다. 프레임 드랍이 결과물에 남기 때문이다. 오프라인 스테핑은 느린 기기에서도 정확한 24fps를 보장한다.

- 해상도 1080×1920, 24fps, 무음, `avc1`.
- 진행률은 `f / totalFrames`로 정확히 계산해 UI에 표시한다.
- 실패는 프로젝트를 손상시키지 않는다 — export는 순수 읽기 (F-PS-008).

**`renderer`/`scene`/`camera`의 출처 (2026-08-06 추가):** `export.ts`의 `renderFrames`/`iterateFrameTimes`는 위 의사코드에서 `applyFrame`/`evaluate` 줄만 실제로 구현한 **순수 `t` 스테퍼**다 — three.js도, `useFrame`/rAF도 모른다 (테스트가 GPU 없이 돌아야 하므로 의도적). `renderer.render(scene, camera)` 줄이 쓸 살아있는 `WebGLRenderer`/`Scene`/`Camera`는 `PrevizCanvas`의 `onReady?: (state: { gl, scene, camera }) => void` prop(`src/react/PrevizCanvas.tsx`)에서 나온다 — R3F `<Canvas onCreated>`를 감싼 것으로, 캔버스가 마운트되고 이 컴포넌트의 자식(`CameraRig`, `ActorRig`, ...)이 첫 프레임을 적용한 뒤 한 번 호출된다. export 캡처 루프는 (아직 구현되지 않음, 이 스캐폴딩만 존재) `onReady`로 핸들을 한 번 얻고, `iterateFrameTimes`가 낸 각 `t`마다 `PrevizCanvas`를 그 `t`로 리렌더해 `useLayoutEffect`들이 동기적으로 `camera`/`scene`에 적용되게 한 다음 `gl.render(scene, camera)`를 직접 호출한다 — R3F의 `useFrame` 루프(=rAF 기반, 프리뷰 전용)는 절대 거치지 않는다. 이건 장식이 아니라 필수다: 탭이 백그라운드/숨김 상태면 `requestAnimationFrame`은 아예 실행되지 않고(브라우저가 절전을 위해 멈춘다), 긴 export가 그 상태로 멈춰버린다 — `gl.render`를 직접 호출하는 경로는 이 문제와 무관하다.

---

## 7. 실패 처리

| 상황 | 동작 |
| --- | --- |
| invalid graph | **재생하지 않는다.** 복구 안내를 띄운다 (F-PS-003). |
| 에셋 로드 실패 | fallback 프리미티브로 대체하고 계속 재생한다. |
| WebGL 컨텍스트 손실 | 에러 상태로 전환, 프로젝트 데이터는 그대로. 재시도 제공. |

런타임 오류가 편집 중인 프로젝트를 손상시켜서는 안 된다 (F-PS-003 인수 조건). 런타임이 그래프를 변형하지 않으므로 이는 구조적으로 보장된다.

**dev 환경 노트 (2026-08-06 수정):** `apps/web`은 `next.config.ts`에서 `reactStrictMode: false`로 명시적으로 끈다. `@react-three/fiber@9.7.0`의 `<Canvas>`는 unmount 시 `gl.forceContextLoss()`를 500ms 뒤에 무조건 예약하고, 그 canvas가 그사이 재사용됐는지 확인하지 않는다 (`unmountComponentAtNode`, R3F 내부). Next의 app router는 dev에서 기본적으로 React Strict Mode를 켜고, Strict Mode는 mount 직후 effect를 한 번 더 mount→cleanup→mount로 왕복시킨다 — 이 cleanup이 바로 그 500ms 예약을 걸고, 두 번째 mount는 (같은 canvas·같은 renderer를 재사용하며) 정상 렌더를 계속하지만, 예약된 타이머는 취소되지 않은 채 살아있다가 ~500ms 뒤 지금 살아있는 컨텍스트를 강제로 잃게 만든다. 위 표의 "WebGL 컨텍스트 손실" 에러 상태·재시도는 여전히 유효한 방어선(진짜 컨텍스트 손실 — 탭 절전, GPU 드라이버 리셋 등 — 은 계속 이 경로로 처리된다)이지만, dev에서 매 첫 로드마다 그 상태로 떨어지는 건 이 R3F/Strict Mode 상호작용 때문이었다 (업스트림 미해결: [pmndrs/react-three-fiber#1004](https://github.com/pmndrs/react-three-fiber/issues/1004)). Strict Mode를 끄는 건 dev 전용 진단 기능 하나를 끄는 것뿐이고, 프로덕션 빌드는 애초에 effect를 두 번 부르지 않으므로 이 경로에 영향받지 않는다.

---

## 8. 테스트

- **fixture 스냅샷** — 3개 fixture × `t ∈ {0, 0.25, 0.5, 0.75, 1}·duration`에서 `evaluate` 결과를 스냅샷. React 없이 순수 호출. (F-PS-003 “고정 fixture 3개가 동일하게 재생된다”)
- **결정론** — 같은 `t`를 두 번, 그리고 역순으로 호출해도 동일.
- **샷 경계** — `t`가 샷 경계 직전/직후에서 올바른 `shotIndex`를 낸다. 마지막 프레임(`t === duration`)이 범위를 벗어나지 않는다.
- **beat 타이밍** — beat 시작/끝에서 `activeAction`이 그래프와 일치.
- **reduced motion** — 켜면 handheld 노이즈 진폭이 정확히 0.
