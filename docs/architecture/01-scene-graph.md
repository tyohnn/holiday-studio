# Scene Graph 계약 v0.1

> 이 문서가 Previz Studio의 **SSOT 계약**이다. 에이전트·런타임·export·share·버전 히스토리가 전부 이 구조 하나만 본다.
> 구현: `packages/scene-graph`. 스키마가 바뀌면 이 문서를 먼저 고치고 `SCENE_GRAPH_VERSION`을 올린다.

관련 스펙: `F-PS-002` (agent & validator), `F-PS-003` (runtime), `F-PS-004` (timeline), `F-PS-005` (revision), `F-PS-006` (actor id/color), `F-PS-007` (version history).
관련 결정: [`D-03`, `D-04`, `D-08`](./00-decisions.md).

---

## 0. 불변식 (validator가 강제 — 프롬프트 신뢰 금지)

| # | 불변식 |
| --- | --- |
| I-1 | `aspect === "9:16"`, `fps === 24` |
| I-2 | `5 ≤ totalDurationSec ≤ 15` |
| I-3 | 씬 1개, `1 ≤ shots.length ≤ 3` |
| I-4 | `1 ≤ actors.length ≤ 2` |
| I-5 | `0 ≤ props.length ≤ 5` |
| I-6 | 샷은 **연속·비중첩**이며 `[0, totalDurationSec]`을 빈틈없이 덮는다 |
| I-7 | 모든 `beat`의 `[startSec, startSec+durationSec]`는 소속 샷 구간 안에 있다 |
| I-8 | 한 배우의 beat끼리 시간 중첩 금지 |
| I-9 | `action`은 지원 vocabulary 5종만 |
| I-10 | 모든 id 참조(`actorId`, `propId`, `target.ref`)가 실재한다 (dangling 금지) |
| I-11 | `actor.id`는 프로젝트 수명 동안 **불변**, `colorTag.key`는 프로젝트 내 유일 |
| I-12 | 좌표는 유한 실수이며 `|x|, |z| ≤ 20`, `0 ≤ y ≤ 10` (미터) |

**검증은 2단계다.** `parse`(스키마 형태) → `validate`(불변식). 둘 다 통과하지 못한 그래프는 **저장하지도, 런타임에 넘기지도 않는다** (F-PS-003 인수 조건).

**축소(clamp)는 거부가 아니다.** 상한 초과 요청은 의미를 보존하며 줄이고(샷 4→3은 마지막 둘을 병합, 20초→15초는 비례 축소), `ClampReport[]`로 무엇을 왜 줄였는지 남긴다. UI는 이를 문장으로 보여 준다 (FR-01, US-PS-001).

**축소가 일어나는 층은 두 개다.** 이 구분을 놓치면 I-4와 `ActorId` 타입이 서로 모순된다.

| 층 | 대상 | 이유 |
| --- | --- | --- |
| `SceneDraft` (LLM 출력) | **배우 수 축소 (N → 2)** | `ActorId`가 2값 닫힌 열거형이라 그래프 타입은 애초에 3명을 표현할 수 없다. “네 명의 친구”(P-09)를 받으려면 draft 단계에서 열린 배우 목록을 허용하고 거기서 줄여야 한다. |
| `SceneGraph` | 샷 수, 소품 수, 길이, 좌표 범위 | 그래프 타입으로 표현 가능한 초과분. |

배우 축소를 그래프 층에만 두면 D-08(“상한은 validator가 강제”)이 거짓이 된다 — 모델이 알아서 2명으로 줄여 오기를 기대하는 셈이기 때문이다. 그래프 층의 배우 clamp는 중복 `id` 방어로만 남긴다. draft 층의 정의는 [`04-agent.md`](./04-agent.md) §1.

**I-11의 “`actor.id` 불변”은 단일 스냅샷으로 검증할 수 없다.** `validate()`는 그래프 하나만 본다. 따라서 이 절반은 **구성으로 강제**한다 — `actor.id`를 대상으로 삼는 `PatchOp`이 아예 존재하지 않는다. 테스트는 검증이 아니라 그 부재를 지킨다.

---

## 1. 좌표계·단위

- 오른손 좌표계, **Y-up**. three.js 기본과 동일.
- 단위는 **미터**. 지면은 `y = 0` 평면.
- 배우는 `+Z`를 정면으로 두고 `rotationY`(라디안)로 회전.
- 카메라 화각은 **수직 FOV(도)**, 9:16 세로 프레임 기준.
- 시간 단위는 **초(실수)**. 프레임 인덱스는 런타임 파생값(`floor(t * fps)`)이며 그래프에 저장하지 않는다.

---

## 2. 타입

```ts
const SCENE_GRAPH_VERSION = "0.1";

type SceneGraph = {
  schemaVersion: "0.1";
  id: string;                    // 그래프 스냅샷 id (버전마다 새로 발급)
  meta: Meta;
  environment: Environment;
  actors: Actor[];               // 1..2
  props: Prop[];                 // 0..5
  shots: Shot[];                 // 1..3, 연속·비중첩
};

type Meta = {
  title: string;
  sourcePrompt: string;          // 사용자 원문. 절대 덮어쓰지 않는다.
  aspect: "9:16";
  fps: 24;
  totalDurationSec: number;      // 5..15, shots 합과 일치해야 함
  mood?: string;                 // 자유 텍스트. 렌더에 영향 없음. look-up 단계로 전달할 의도 보존용.
};

type Environment = {
  preset: "interior" | "exterior" | "abstract";
  ground: { size: number; color: Hex };        // size: 한 변 길이(m)
  lighting: {
    ambient: number;                            // 0..1
    key: { intensity: number; azimuthDeg: number; elevationDeg: number };
  };
};

type Actor = {
  id: ActorId;                   // "actor_a" | "actor_b" — 불변 (I-11)
  name: string;                  // "빨간 코트 여자"
  label: "A" | "B";              // 색과 별개의 텍스트 식별자 (F-PS-006 색각 접근성)
  colorTag: { key: ColorKey; hex: Hex };
  heightM: number;               // 1.4..2.1, 기본 1.7
  start: { position: Vec3; rotationY: number };
};

type Prop = {
  id: string;                    // "prop_1" ...
  name: string;
  kind: "box" | "cylinder" | "sphere" | "plane";
  size: Vec3;                    // kind별 해석: box=whd, cylinder=[r,h,r], sphere=[r,r,r], plane=[w,1,d]
  position: Vec3;
  rotationY: number;
  color: Hex;
};

type Shot = {
  id: string;                    // "shot_1" ...
  index: number;                 // 0-based, shots 배열 순서와 일치
  startSec: number;              // 샷 시작 (I-6)
  durationSec: number;           // >= 1.0
  camera: Camera;
  beats: Beat[];
};

type Camera = {
  framing: "wide" | "medium" | "close" | "over_shoulder" | "low" | "high";
  subject: Ref;                  // 이 샷이 누구/무엇을 보는가 (의도)
  move: "static" | "dolly_in" | "dolly_out" | "pan" | "orbit" | "handheld";
  easing: "linear" | "ease_in_out";
  start: CameraPose;             // 해석된 수치 (SSOT)
  end?: CameraPose;              // move !== "static" 이면 필수
};

type CameraPose = { position: Vec3; lookAt: Vec3; fovDeg: number };  // fovDeg 20..75

type Beat = {
  id: string;
  actorId: ActorId;
  action: "idle" | "walk" | "look_at" | "point" | "sit";
  startSec: number;              // 절대 시간 (샷 상대 아님)
  durationSec: number;
  params: BeatParams;            // action별 판별 유니온
};

type BeatParams =
  | { action: "idle" }
  | { action: "walk";    to: Vec3; speedMps?: number }
  | { action: "look_at"; target: Ref }
  | { action: "point";   target: Ref }
  | { action: "sit";     target?: Ref };        // 앉을 소품

type Ref =
  | { kind: "actor"; ref: ActorId }
  | { kind: "prop";  ref: string }
  | { kind: "point"; at: Vec3 };

type Vec3 = [number, number, number];
type Hex = `#${string}`;
type ActorId = "actor_a" | "actor_b";
type ColorKey = "red" | "blue" | "amber" | "green" | "violet" | "cyan";
```

### 카메라는 **그 시점의** 피사체 위치로 해석한다

`resolveCamera`는 `subject`가 배우일 때 `actor.start.position`(작성 시점의 정적 위치)이 아니라 **그 포즈가 적용되는 시각의 배우 위치**를 쓴다.

| 포즈 | 피사체 위치를 읽는 시각 |
| --- | --- |
| `move === "static"`의 `start` | 샷의 **중간** (`startSec + durationSec/2`) |
| 그 외의 `start` | 샷 시작 (`startSec`) |
| `end` | 샷 끝 (`startSec + durationSec`) |

**왜 이 규칙인가.** 이 제품의 배우는 걷는다 — `walk`는 지원 동작 5종 중 하나이고, 대부분의 장면이 이동을 포함한다. 정적 `actor.start`를 기준으로 카메라를 잡으면, 앞 샷에서 배우가 이동한 뒤의 샷은 **아무도 없는 공간을 비춘다.**

이건 가정이 아니라 실측이다. `alley-encounter`의 3번 샷(t=6\~9)은 `actor_a`가 이미 `[-1.5,0,-4] → [-0.5,0,0]`으로 걸어간 뒤인데 카메라는 원래 자리를 향하도록 계산돼 있었다. GPU readback 결과 **561,600픽셀 전부가 배경**이었고, 카메라 행렬을 손으로 투영해 보니 지면 평면과의 교차점이 73m 밖 — 12×12 지면 바깥이라 화면에 아무것도 들어오지 않는다.

`static`만 중간 시각을 쓰는 이유: 카메라가 고정인데 배우가 A→B로 걸으면, 시작 위치로 잡으면 배우가 프레임 밖으로 걸어 나간다. 중간을 잡으면 샷 내내 프레임 안에 머문다. 움직이는 카메라는 시작·끝을 각각 따라가면 되므로 그럴 필요가 없다.

**배우 위치의 시간 함수는 계약 패키지에 둔다.** `t` 시점의 루트 위치는 beat와 walk 목표로부터의 순수 파생이지 렌더링 관심사가 아니다. `resolveCamera`와 런타임이 각자 구현하면 또 하나의 이중 진실이 된다 — 그리고 이번 결함이 정확히 그 형태였다.

**회귀 방어.** 모든 fixture의 모든 샷에 대해, 피사체가 `start`/중간/`end` 시각에 카메라 절두체 안에 있는지 검사한다. 투영 계산은 순수하므로 WebGL 없이 테스트한다. 이 테스트가 없었기 때문에 "재생은 되는데 아무것도 안 보이는" 장면이 모든 단위 테스트를 통과했다.

---

### 왜 `framing`/`move`(의도)와 `CameraPose`(수치)를 둘 다 저장하나

수치만 있으면 “더 가까이”를 해석할 근거가 없고, 의도만 있으면 결정론적 재생이 불가능하다.
**의도는 에이전트가 정하고, 수치는 순수 함수 `resolveCamera(framing, move, subject, sceneGraph)`가 만든다.** 두 값은 항상 함께 갱신되며 수치가 렌더의 SSOT다. 이 덕분에 `"카메라를 더 가까이"`는 `framing: medium → close` 한 줄 패치로 끝난다.

---

## 3. 결정론 (D-04)

런타임은 `(SceneGraph, t) → Frame` 순수 함수다.

- 물리·난수·프레임 누적 상태 없음. 걸음 사이클 등은 `t`에서 직접 계산하는 절차적 함수.
- 난수가 필요하면 `SceneGraph.id` 시드 PRNG만 쓴다.
- **런타임은 scene graph를 절대 변형하지 않는다** (F-PS-003 데이터 규칙).

이 성질이 (a) 오프라인 프레임 스테핑 export(D-02), (b) fixture 스냅샷 테스트, (c) share viewer가 제작자와 동일 프레임을 보는 것을 동시에 보장한다.

---

## 4. 패치 계약 (F-PS-005)

수정은 그래프 재생성이 아니라 **도메인 op**다. 에이전트는 op 목록만 낸다.

```ts
type PatchOp =
  // camera
  | { op: "set_camera_framing"; shotId: string; framing: Camera["framing"] }
  | { op: "set_camera_move";    shotId: string; move: Camera["move"] }
  | { op: "set_camera_subject"; shotId: string; subject: Ref }
  | { op: "nudge_camera";       shotId: string; axis: "in" | "out" | "left" | "right" | "up" | "down"; meters: number }
  // blocking
  | { op: "move_actor";     actorId: ActorId; to: Vec3 }
  | { op: "nudge_actor";    actorId: ActorId; direction: "left" | "right" | "forward" | "back"; meters: number }
  | { op: "face_actor";     actorId: ActorId; target: Ref }
  | { op: "set_beat";       shotId: string; beat: Beat }
  | { op: "remove_beat";    beatId: string }
  // timing
  | { op: "set_shot_duration"; shotId: string; durationSec: number }
  | { op: "add_shot";          afterShotId: string | null; shot: Omit<Shot, "index" | "startSec"> }
  | { op: "remove_shot";       shotId: string }
  | { op: "reorder_shots";     order: string[] }
  // presentation
  | { op: "set_actor_name";  actorId: ActorId; name: string }
  | { op: "set_environment"; patch: Partial<Environment> };
```

적용 파이프라인 — `applyPatch(graph, ops)`:

1. op 목록을 **원자적으로** 적용한다. 하나라도 실패하면 전체 롤백, 그래프는 그대로.
2. `normalize()` — 샷 `index`/`startSec` 재계산, `totalDurationSec` 재계산, 카메라 수치 재해석.
3. `clamp()` — 불변식 위반을 의미 보존하며 보정, `ClampReport[]` 수집.
4. `validate()` — 통과 못 하면 **롤백하고 실패 reason code 반환**.

**최소성 요구** (F-PS-005 / US-PS-004 인수 조건): 카메라만 고쳤으면 배우·beat·다른 샷 노드는 **바이트 단위로 동일**해야 한다. `normalize`가 무관한 노드를 건드리지 않도록 구현하고, 테스트로 diff 범위를 검증한다.

**절대 하지 않는 것** — `applyPatch`는 `actor.id`, `colorTag.key`, `meta.sourcePrompt`를 바꾸지 않는다 (I-11).

### 수동 카메라 조정은 `camera.offset`에 남는다 (v0.1 결함 수정)

**발견된 결함.** `nudge_camera`는 원래 `camera.start`에 델타를 구워 넣고 버렸다. `Tracking.nudges`가 `applyPatch` 호출마다 새로 만들어지므로, **이후에 같은 샷의 카메라를 재파생하는 패치**(피사체 배우가 움직여서 `resolveCamera`가 다시 도는 경우)가 그 조정을 조용히 지웠다.

실측 (`single-actor-monologue`, `nudge in 1.5m` → `move_actor [1,0,1]`):

```
base                       [0, 1.6, 3]
after nudge in 1.5m        [0, 1.574, 1.500]   ← 1.5m 가까워짐
after move_actor           [1, 1.6, 4]
control (nudge 없이 동일 이동) [1, 1.6, 4]      ← 바이트 단위 동일
```

에러도 `ClampReport`도 없이 사용자의 명시적 편집이 사라진다. 기존 512개 테스트가 못 잡은 이유는 최소성 테스트가 **카메라만 고친 패치**와 **배우만 고친 패치**를 각각 검사할 뿐 **턴을 가로질러 합성**하지 않기 때문이다. `patch.ts`의 주석은 이미 "nudges are cumulative deltas, never re-derived away"라고 주장하고 있었다 — 호출 1회 안에서만 참이었다.

**계약.** 카메라의 저장 불변식은 이제 다음과 같다.

```
camera.start / camera.end  =  resolveCamera(framing, move, subject)  +  camera.offset
```

```ts
type CameraOffset = {
  forward: number   // in/out — 시선 방향, meters
  right:   number   // right/left — 수평 카메라-오른쪽
  up:      number   // up/down — 월드 +Y
}
```

- `nudge_camera`는 포즈가 아니라 `offset`에 누적된다. 반대 방향 nudge는 상쇄되고, 0이 되면 필드 자체가 사라진다.
- 재파생은 **base를 다시 계산한 뒤 offset을 그 위에 다시 얹는다.** 따라서 자동 추적(배우를 따라감)과 수동 조정(사람이 정한 거리)이 동시에 유지된다.
- offset은 월드 좌표가 아니라 **파생 포즈의 자체 basis**에 저장된다. 피사체가 회전해도 조정이 함께 따라간다.
- offset은 파생된 base에만 적용할 수 있다 — 이미 offset이 반영된 `camera.start`에 다시 적용하면 두 배가 되므로, **새 nudge도 재파생을 유발한다.**

**따라오는 성질** — 사람이 뷰포트에서 카메라를 드래그하는 편집기(v0.2 후보)는 새 계약을 요구하지 않는다. 드래그를 mouse-up에서 `nudge_camera` op 하나로 합치면 위 경로를 그대로 탄다. `set_camera_pose` 같은 절대 포즈 op은 필요 없고, 넣으면 오히려 파생·자동 추적을 잃는다.

**남은 한계** — subject 없이 허공을 겨누는 완전 자유 카메라는 이 모델로 표현되지 않는다. "더 가까이"도 자동 추적도 정의되지 않으므로 v0.1/v0.2 범위 밖으로 둔다.

---

## 5. 버전 히스토리 (F-PS-007)

append-only. 복원은 삭제가 아니라 **앞으로 복제**한다.

```ts
type Version = {
  id: string;
  projectId: string;
  seq: number;                   // 1부터 증가
  graph: SceneGraph;             // 전체 스냅샷 (diff 아님 — 15초짜리 그래프는 작다)
  origin:
    | { kind: "generate"; prompt: string }
    | { kind: "revise";   prompt: string; ops: PatchOp[] }
    | { kind: "restore";  fromVersionId: string };
  clampReports: ClampReport[];
  createdAt: string;             // ISO 8601
};
```

- 성공한 generate/revise마다 새 버전. 실패는 버전을 만들지 않는다.
- `restore(v)`는 `v.graph`를 복사해 **새 최신 버전**을 만든다. 기존 히스토리는 지우지 않는다 (US-PS-007).
- export와 share는 **특정 `versionId`를 고정**해서 가리킨다 (F-PS-008, F-PS-009).

---

## 6. 실패 분류

사용자 문구와 운영 reason code를 분리한다 (F-PS-002 인수 조건).

| reason code | 뜻 | 사용자에게 |
| --- | --- | --- |
| `structured_output_failed` | LLM이 스키마 형태를 못 냄 | 다시 시도 제안 |
| `validation_failed` | 불변식 위반, repair 1회 후에도 실패 | 어떤 부분이 문제인지 + 재작성 유도 |
| `unsupported_action` | vocabulary 밖 동작 요청 | 지원 동작 5종 안내 + 가장 가까운 대안 |
| `dangling_reference` | 없는 배우/소품 지목 | 존재하는 대상 나열 |
| `ambiguous_revision` | 대상 샷/배우를 특정 못 함 | 적용한 해석을 명시하거나 되묻기 |
| `out_of_scope` | v0.1 범위 밖 (사운드, 4번째 샷 등) | 무엇이 범위 밖인지 + 대안 |

**무응답 금지** — 어떤 실패도 조용한 no-op으로 끝내지 않는다 (US-PS-004/005).

---

## 7. Fixture

`packages/scene-graph/fixtures/`에 고정 fixture 3종을 둔다 (F-PS-003 인수 조건 “고정 fixture 3개가 동일하게 재생된다”).

| fixture | 목적 |
| --- | --- |
| `alley-encounter` | 2배우·3샷·카메라 무브 — 대표 시나리오 (비 오는 골목 조우) |
| `single-actor-monologue` | 1배우·1샷·static — 최소 케이스 |
| `max-bounds` | 2배우·3샷·소품 5개·15초 — 상한 스트레스 |

이 fixture들은 런타임·타임라인·export 개발을 에이전트 완성 **전에** 시작할 수 있게 하는 차단 해제 장치다.
