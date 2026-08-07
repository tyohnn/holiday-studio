# Scene Planning Agent 설계 v0.1

구현: `packages/agent` (`@previz/agent`).
관련 스펙: `F-PS-002` (agent & validator), `F-PS-005` (natural-language revision).
관련 결정: [`ADR-PS-001`](https://app.notion.com/p/3b4346dac45681c1aa20d4822e578668) (WorkflowAgent 채택), [`D-03`, `D-08`, `D-10`](./00-decisions.md), 계약: [`01-scene-graph.md`](./01-scene-graph.md).

런타임 확인 완료: `@ai-sdk/workflow@1.0.55`, `ai@7.0.55`, `workflow@4.8.0` — 전부 정식 릴리스이며 베타 의존이 아니다.

---

## 1. 핵심 원칙: LLM에게 계산을 시키지 않는다

`F-PS-002`의 인수 조건은 “대표 프롬프트 10개 중 8개 이상 valid output”이다. 이 수치를 지배하는 것은 모델 품질이 아니라 **모델에게 무엇을 요구하느냐**다.

LLM이 카메라 위치·시선 벡터·샷 시작 시각·총 길이를 직접 만들면, 하나만 어긋나도 불변식이 깨진다. 그래서 **LLM은 의도만 낸다.**

```
프롬프트 ──LLM──▶ SceneDraft ──materialize()──▶ SceneGraph ──clamp()──▶ validate()
                  (의도)        (결정론적, 순수)     (계약)
```

`SceneDraft`는 `SceneGraph`에서 **계산 가능한 모든 것을 뺀** 형태다.

| LLM이 내는 것 | `materialize()`가 채우는 것 |
| --- | --- |
| 배우 이름, 지면 위치 `[x, z]` | `actor.id`, `label`, `colorTag`, `heightM` 기본값, `position`의 `y = 0` |
| 소품 종류·크기·지면 위치 | `prop.id` |
| 샷별 `framing` / `move` / `subject` / `easing` | `camera.start` / `camera.end` (`resolveCamera`) |
| 샷별 `durationSec` | `shot.index`, `shot.startSec`, `meta.totalDurationSec` |
| beat의 action·대상·샷 내 상대 순서 | `beat.id`, 절대 `startSec`, 샷 구간 안으로의 배치 |

좌표는 **지면 2D `[x, z]`만** 받는다. 배우와 소품은 지면에 있고 `y`는 파생값이다. 3D 벡터를 요구하지 않는 것만으로 실패 원인 하나가 통째로 사라진다.

`materialize()`는 순수 함수이며 `@previz/scene-graph`에 둔다. 에이전트 패키지가 아니라 계약 패키지의 일부다 — 런타임·테스트도 draft에서 그래프를 만들 수 있어야 한다.

### 구현하며 확정한 것들

```ts
materialize(draft, { id, sourcePrompt }): { graph, reports }
```

- **`id`와 `sourcePrompt`는 draft가 아니라 호출자가 준다.** draft에 `sourcePrompt`를 두면 모델이 “절대 덮어쓰지 않는다”고 못박은 필드를 덮어쓸 수 있게 된다. `id`는 순수성 때문에 바깥에서 주입한다 (D-04) — `version.ts`가 이미 쓰는 패턴과 같다.
- **beat `order`는 “최종 배우별”로 해석한다.** 샷 안에서 최종 `actorId`로 묶고 `order` 순으로 정렬한 뒤 샷 구간을 등분한다. I-8이 신경 쓰는 축이 배우별 겹침이고, 배우 축소로 두 draft 배우가 한 명으로 합쳐졌을 때 두 개의 겹치는 스케줄이 아니라 하나로 자연히 병합되기 때문이다. 구간 분할이므로 I-7·I-8이 **구성상** 성립한다.
- **환경은 좌표가 아니라 힌트로 받는다.** draft는 `preset` + `timeOfDay` + `brightness`만 내고, `ground`/`lighting` 수치는 preset별 기본값 표에서 나온다. §1의 원칙(모델에게 계산을 시키지 않는다)을 조명에도 적용한 것이다.
- draft의 좌표는 스키마 단계에서 `[-20, 20]`으로 묶는다 — I-12 위반이 `validate()`까지 가지 않고 경계에서 즉시 걸린다.

---

## 2. 툴 두 개

`WorkflowAgent`의 툴 execute는 `'use step'`으로 durable step화한다 (ADR-PS-001).

### `plan_scene`

- 입력: 사용자 프롬프트 원문.
- 출력: `SceneDraft` (zod 구조화 출력).
- 처리: `materialize` → `clamp` → `validate`. 실패 시 **repair 1회** (§3).
- 결과: 유효한 `SceneGraph` + `ClampReport[]`, 또는 reason code.

### `revise_scene`

- 입력: 현재 `SceneGraph` + 사용자 발화.
- 출력: **`PatchOp[]` 또는 거절.** 전체 그래프는 어느 쪽으로도 낼 수 없다.
- 처리: `applyPatch` (원자적 적용 → normalize → clamp → validate).
- 결과: 새 `SceneGraph` + 적용된 op 목록, 또는 롤백 + reason code.

```ts
type ReviseSceneOutput =
  | { kind: "ops"; ops: PatchOp[] }          // 최소 1개
  | { kind: "decline"; reasonCode: "ambiguous_revision" | "out_of_scope" | "unsupported_action"; userMessage: string };
```

**거절 채널이 왜 필요한가 (수정 이력).** 처음 이 문서는 출력을 `{ ops: PatchOp[] }` 하나로만 규정했다. 전체 그래프 재생성을 구조적으로 막는다는 목적은 맞았지만, **모델이 "이건 못 합니다"라고 말할 방법까지 함께 막아 버렸다.** `ops`가 최소 1개로 강제되므로 모델은 무슨 요청을 받든 무언가를 바꿔야 한다.

그 결과 §6이 정의한 `ambiguous_revision`과 `out_of_scope`가 메시지까지 준비된 채 **도달 불가능한 코드**가 됐고, §6의 "조용한 no-op 금지"가 오히려 뒤집혔다 — 모델이 "더 극적으로"(R-05)나 "배경 음악을 추가해줘"에 대해 **아무 op이나 만들어 내는 것**이 유일하게 허용된 동작이 된다. 조용한 무응답보다 나쁘다. 사용자는 자기가 요청하지 않은 변경을 받는다.

판별 유니온으로 바꾸면 최소성은 그대로 유지된다 — 어느 분기에도 그래프가 들어갈 자리가 없다 — 면서 거절이 표현 가능해진다. `revise_scene`의 실모델 스위트(RM-04 모호, RM-08 범위 밖)가 검사하는 것이 정확히 이 동작이다.

전체 그래프 재생성을 금지하는 것이 `F-PS-005`의 “영향을 받는 노드만 patch” 요구를 **구조적으로** 만족시키는 방법이다. 모델에게 “나머지는 그대로 두라”고 부탁하는 방식은 지켜지지 않는다.

이 두 개가 사용자-facing 툴의 전부다. export와 analytics는 에이전트 툴이 아니라 하류 소비자다.

---

## 3. Repair 루프 — 정확히 1회

`F-PS-002` 정상 동작: `parsing → validating → repairing → ready | failed`.

1. 1차 출력이 `validate()`를 통과하면 끝.
2. 실패하면 **`ValidationIssue[]`를 그대로** 모델에 되먹인다 (사람 말로 요약하지 않는다 — `invariant`, `path`, `message`가 모델에게 가장 유용한 신호다). 프롬프트가 아니라 **직전 출력을 고치라고** 지시한다.
3. 2차도 실패하면 중단하고 reason code를 낸다. 3차는 없다 — 첫 preview P50 90초 예산 안에서 무한 재시도는 사치다.

`repair rate`를 계측한다 (F-PS-002 이벤트). repair율이 높으면 프롬프트가 아니라 §1의 draft 경계를 다시 봐야 한다는 신호다.

---

## 4. 범위 축소는 모델이 아니라 코드가 한다 (D-08)

시스템 프롬프트에 상한을 적되, **그것을 신뢰하지 않는다.** 초과 출력은 `clamp()`가 의미를 보존하며 줄이고 `ClampReport`를 낸다.

에이전트의 책임은 축소를 막는 것이 아니라 **축소를 사용자에게 말하는 것**이다. `ClampReport[]`의 `humanMessage`를 채팅에 그대로 흘린다. P-09(배우 4명·30초)가 조용히 2명·15초가 되면 그 프롬프트는 게이트에서 FAIL이다.

HITL(`needsApproval`)은 v0.1에 넣지 않는다. 축소를 승인받으려 멈추면 “3분 내 첫 재생”이 깨진다. 먼저 만들고, 무엇을 줄였는지 보여 주고, 사용자가 말로 되돌리게 한다 — 그것이 이 제품의 루프다.

---

## 5. 스트리밍과 내구성

### 구현하며 확인한 API 현실 (ADR-PS-001과 어긋나는 부분)

`node_modules`에서 실제 타입을 확인한 결과 두 가지가 ADR의 서술과 다르다. **ADR을 뒤집는 게 아니라 배선 위치가 다르다.**

1. **`WorkflowAgent.generate()`는 없다.** 호출하면 `Not implemented`를 던진다. 구조화 출력 한 번을 받을 때도 `.stream({ output: Output.object({ schema }) })`를 쓴다. ADR의 “`stream()` 중심 — `generate()` 패턴과 다름”이 예상보다 강한 형태로 사실이었다.
2. **`getWritable()`과 `'use workflow'` / `'use step'` 런타임은 `@ai-sdk/workflow`가 아니라 별도 `workflow` 패키지(Workflow DevKit)에 있다.** 따라서 `@previz/agent`는 `getWritable()`을 스스로 호출할 수 없고, 호출해서도 안 된다 — 그러면 순수 로직 패키지가 Next 번들러 플러그인에 묶인다.

**결정** — `planScene`/`reviseScene`은 `writable?: WritableStream`을 **매개변수로 받는다.** `getWritable()` 호출과 DevKit 플러그인 배선은 `apps/web` 쪽 `'use workflow'` 라우트가 담당한다. 덕분에 에이전트 패키지는 Node·vitest에서 API 키 없이 그대로 테스트된다.

`'use step'` 지시자는 툴 `execute` 첫 문장에 그대로 둔다 — 평범한 Node에서는 무해하고, DevKit 플러그인을 통과할 때만 durable step이 된다.

### `apps/web`이 해야 하는 배선

1. env: `ANTHROPIC_API_KEY`, 선택적 `PREVIZ_AGENT_MODEL_ID`
2. `next.config.ts`에 Workflow DevKit의 Next 플러그인 추가 — 안 하면 `'use step'`이 그냥 주석이 되고 내구성이 없다
3. `'use workflow'` 라우트가 `WorkflowAgent`를 만들고 `tools: { plan_scene, revise_scene }`를 붙인 뒤 `getWritable()`을 `writable`로 넘긴다
4. 결과의 `graph` / `clampReports` / `appliedOps` / `reasonCode`를 버전 히스토리에 저장한다 — 에이전트 패키지는 저장소를 직접 부르지 않는다

---

- 출력은 `getWritable()` + `WorkflowChatTransport`로 Studio 채팅에 연결한다. 생성 중 새로고침해도 이어진다 (ADR-PS-001 근거).
- 생성 단계(`parsing`/`validating`/`repairing`)를 진행 상태로 흘린다 — `US-PS-002`, 그리고 UX 원칙 3(“에이전트 작업 중에도 진행 상태를 보여 도파민을 끊지 않는다”).
- `runtimeContext` / `toolsContext`에는 **직렬화 가능한 값만** 넣는다. Supabase 클라이언트·DB 핸들 금지 (ADR-PS-001 트레이드오프). 저장은 워크플로 바깥에서 `projectId`/`versionId`로 한다.

---

## 6. 실패는 언제나 말이 된다

`01-scene-graph.md` §6의 reason code를 그대로 쓴다. 어떤 경로로도 **조용한 no-op으로 끝나지 않는다** (US-PS-004/005).

- `unsupported_action` — 지원 5종을 안내하고 가장 가까운 해석을 제안한다. P-10(공중제비·검·폭발)이 이 경로다.
- `ambiguous_revision` — 되묻거나, 적용한 해석을 명시한다. R-05(“더 극적으로”)가 이 경로다.
- 운영 reason code와 사용자 문구를 분리한다 (F-PS-002 인수 조건).

---

## 7. 테스트 (D-10)

인수 조건을 그대로 테스트 이름에 박는다.

| 테스트 | 근거 |
| --- | --- |
| `materialize`가 draft에서 유효한 그래프를 만든다 (fixture별) | F-PS-002 |
| invalid graph가 런타임에 전달되지 않는다 | F-PS-002 인수 조건 |
| 같은 입력이 안정적인 범위·구조를 낸다 | F-PS-002 인수 조건 |
| `revise_scene`이 그래프 전체가 아니라 `PatchOp[]`만 낸다 | F-PS-005 |
| 실패가 사용자 문구와 reason code로 분리된다 | F-PS-002 인수 조건 |
| 대표 프롬프트 10종 중 8개 이상 통과 | 릴리스 게이트 |

LLM 호출이 들어가는 테스트는 두 층으로 나눈다.

- **결정론 층** (기본 CI): `materialize`·`clamp`·`applyPatch`·reason code 매핑은 모델 없이 전부 테스트한다. 실패 사례를 고정 draft/op JSON으로 박아 둔다.
- **모델 층** (수동·주기 실행): 대표 프롬프트 10종 하네스. 느리고 비용이 들며 결정론적이지 않으므로 일반 CI에 넣지 않고, 통과 수치를 기록한다.
