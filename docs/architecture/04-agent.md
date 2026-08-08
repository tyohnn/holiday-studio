# Scene Planning Agent 설계 v0.1

구현: `packages/agent` (`@previz/agent`).
관련 스펙: `F-PS-002` (agent & validator), `F-PS-005` (natural-language revision).
관련 결정: [`ADR-PS-001`](https://app.notion.com/p/3b4346dac45681c1aa20d4822e578668) (WorkflowAgent 채택), [`D-03`, `D-08`, `D-10`](./00-decisions.md), 계약: [`01-scene-graph.md`](./01-scene-graph.md).

런타임 확인 완료: `@ai-sdk/workflow@1.0.55`, `ai@7.0.55`, `workflow@4.8.0` — 전부 정식 릴리스이며 베타 의존이 아니다.

**모델 라우팅은 Vercel AI Gateway를 경유한다.** `ai@7`에서 `"provider/model"` 문자열 자체가 `LanguageModel`이고(`LanguageModel = GlobalProviderModelId | LanguageModelV4 | ...`), provider 인스턴스를 주지 않으면 게이트웨이가 기본 provider다. 그래서 `model.ts`는 provider를 만들지 않고 id 문자열만 돌려준다 — `@ai-sdk/anthropic` 의존과 `ANTHROPIC_API_KEY` 결합이 사라지고, failover·사용자별 귀속·비용 추적·감사 로그를 게이트웨이가 맡으며, 모델 교체가 문자열 한 줄이 된다. 자격 증명은 `AI_GATEWAY_API_KEY` → `VERCEL_OIDC_TOKEN` 순으로 `@ai-sdk/gateway`가 해석하고, 우리 코드는 어느 쪽도 직접 읽지 않는다.

기본 모델은 `deepseek/deepseek-v4-flash-0731`이며, 슬러그는 게이트웨이의 실제 목록(`https://ai-gateway.vercel.sh/v1/models`)으로 확인했다. **릴리스 게이트는 모델별 측정값이다** — `F-PS-002`의 대표 프롬프트 8/10과 `F-PS-005`의 revision 성공률 80%는 특정 모델에 대한 수치이므로, 이 id를 바꾸면 이전 측정은 무효가 되고 `pnpm --filter @previz/agent test:model`을 다시 돌려 기록해야 한다. 두 파이프라인 모두 구조화 출력에 전적으로 의존하는데 이 모델의 게이트웨이 엔트리는 `tool-use`만 명시하고 JSON-schema 지원은 언급하지 않으므로, §3의 repair 1회와 `structured_output_failed` 경로가 그만큼 더 하중을 받는다.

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

### 관측 툴 — `inspect_scene`, `check_framing`

위 두 개는 **행동** 툴이다. 둘 다 자기가 만든 결과를 볼 수 없다. 이 실명(失明)이 v0.1의 카메라 결함이 머지까지 간 경로다 — 561,600픽셀 전부가 배경인 샷이 208개 테스트를 통과했다. `applyPatch`는 패치가 **구조적으로** 유효한지 답할 뿐 결과가 **보이는지**는 답하지 않는다.

여기서 고칠 축은 행동의 해상도가 아니다. `PatchOp` 15종을 15개 툴로 쪼갰어도 같은 버그가 났다 — 각 op은 여전히 "성공"하니까. 대신 배치 설계가 주는 세 가지(원자적 롤백, 구조적 최소성, P50 90초 예산 안의 단일 왕복)를 잃었을 것이다. 없던 것은 **보는 방법**이다.

| 툴 | 입력 | 답하는 질문 |
| --- | --- | --- |
| `inspect_scene` | `graph` | 지금 씬에 어떤 id가 있고 타이밍·카메라 의도는 무엇인가. 수동 offset이 걸린 샷은 어디인가 |
| `check_framing` | `graph`, `shotId?` | 이 샷이 피사체를 실제로 담고 있는가. 화면의 몇 %를 채우는가 |

둘 다 **순수 함수이며 모델을 부르지 않는다** — step 비용은 들지만 모델 호출 비용은 0이고, API 키 없이 기본 CI에서 전부 테스트된다 (D-10 결정론 층).

`check_framing`이 무엇을 잡고 무엇을 못 잡는지 분명히 해 둔다. `lookAt`이 곧 피사체이므로 **프러스텀 포함은 `resolveCamera`가 만든 어떤 포즈에서도 구조적으로 참**이다. 즉 이것은 v0.1 결함 유형(피사체가 *과거에 있던* 자리를 겨눈 포즈)에 대한 회귀 가드이지 일상적 사용자 오류 탐지기가 아니다. 실제로 에이전트가 행동 근거로 쓰는 신호는 `fit`이다.

| `fit` | 화면 높이 대비 | 사용자가 보는 것 |
| --- | ---: | --- |
| `cropped` | > 1.0 | 머리·발이 잘림 |
| `tight` | 0.7–1.0 | 클로즈업 |
| `balanced` | 0.35–0.7 | 적절 |
| `small` | 0.15–0.35 | 작음 |
| `tiny` | < 0.15 | 점처럼 보임 — 빈 화면으로 읽힘 |

실측 (`single-actor-monologue`, 1.72m 배우, `medium`): 파생 포즈 0.69 (`balanced`) → `nudge in 2m` 2.08 (`cropped`) → `out 6m` 0.23 (`small`).

이로써 `WorkflowAgent`의 agentic loop가 처음으로 **수렴할 대상**을 갖는다: 제안 → 적용 → 관측 → 교정. 그전까지는 1스텝짜리라 사실상 비싼 단발 호출기였다 (§5의 "현재 배선" 참조).

export와 analytics는 에이전트 툴이 아니라 하류 소비자다.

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

### 현재 배선의 실제 상태 (코드 기준)

문서가 그리는 그림과 코드가 다른 지점이 하나 있고, 이것이 다음 결정의 전제라 명시해 둔다.

**`WorkflowAgent`는 들어가 있지만 tool-calling loop는 아니다.**

- `new WorkflowAgent(...)`는 `plan-scene.ts`와 `revise-scene.ts` 두 곳에 있다. 그런데 둘 다 `tools:`를 **넘기지 않는다.** 호출은 `agent.stream({ prompt, output: Output.object({ schema }) })` — 툴 왕복이 없는 **단발 구조화 출력**이다.
- `planSceneTool` / `reviseSceneTool`은 `ai` SDK `Tool`로 export돼 있지만 **저장소 전체에 호출자가 0건이다.** 새로 추가한 `inspectSceneTool` / `checkFramingTool`도 같은 상태다 — 순수 함수(`inspectScene`, `checkFraming`)는 지금 쓸 수 있고, Tool 래퍼는 붙일 루프가 아직 없다.
- `apps/web/lib/studio/scene-workflow.ts`가 `planScene`/`reviseScene`를 직접 부르는 것은 의도된 선택이며 그 파일 헤더에 근거가 적혀 있다 (`apps/web`이 `@ai-sdk/workflow`를 resolve할 수 없음 + `plan` vs `revise`는 LLM이 정할 메타 결정이 아님).
- 반면 **내구성은 실제로 배선돼 있다** — `'use workflow'` 2곳 + `next.config.ts`의 DevKit 플러그인.

즉 `WorkflowAgent`는 지금 *durable execution 래퍼*로 쓰이고 있지 *agentic loop*로는 쓰이지 않는다. 관측 툴을 실제로 태우려면 이 부분을 바꾸는 결정이 필요하다.

### 컨텍스트 윈도우 구성 (측정값)

`revise_scene` 1턴이 모델에게 보내는 것:

| 조각 | 내용 | 크기 |
| --- | --- | --- |
| `instructions` | `REVISE_SCENE_SYSTEM_PROMPT` | 3,408자 ≈ 974 tok |
| `prompt` 앞부분 | `JSON.stringify(graph)` **원본 그대로** | 867 / 3,010 / 3,279자 ≈ 248 / 860 / 937 tok |
| `prompt` 뒷부분 | `User request: {utterance}` | 발화 길이 |
| 출력 제약 | `ReviseSceneOutputSchema` | 스키마 크기만큼 |

`plan_scene`은 시스템 프롬프트 2,518자 ≈ 719 tok + 사용자 프롬프트 원문이고, repair 패스에서만 `ModelMessage[]`로 직전 draft + `ValidationIssue[]`를 덧붙인다.

두 가지를 기록해 둔다.

1. **대화 이력이 없다.** 매 수정이 완전히 새 호출이다. 모델은 직전 턴에 자기가 무엇을 했는지, 사용자가 앞서 무엇을 요청했는지 보지 못한다. "더 극적으로"(R-05) 류가 어려운 구조적 이유가 이것이다.
2. **그래프를 통째로 덤프하며, 거기에는 `camera.start`/`end` 수치 포즈가 포함된다** — §1이 "모델이 계산하면 안 된다"고 못박은 바로 그 숫자다. `inspect_scene` 요약은 같은 씬을 원본의 26–36%로 표현하면서 그 수치를 제외한다. 다만 요약에는 beat id가 없어서(`beatCount`만) `set_beat`/`remove_beat`가 필요한 수정은 원본 덤프를 계속 요구한다 — 교체가 아니라 **루프 안 재조회용**으로 쓰는 이유다.

### 에이전틱 루프 — `read_graph`와 프롬프트 캐싱

단발 구조화 출력의 두 번째 비용은 캐싱이다. 그래프를 프롬프트 앞에 붙이면 **매 턴 프리픽스가 달라져** 캐시가 원천적으로 불가능하다 — 캐시는 접두사 일치인데 그래프는 턴마다 바뀐다. 시스템 프롬프트는 변한 적이 없는데도 매번 full price를 낸다.

`read_graph` 툴로 그래프를 빼면 구조가 이렇게 된다.

```
[시스템 프롬프트] + [툴 정의]     ← 모든 턴·모든 프로젝트에서 동일 → 캐시 대상
[사용자 발화]                     ← 짧고 가변
[read_graph 결과: 그래프]         ← 가변이지만 캐시 지점 이후
```

코딩 에이전트가 저장소를 시스템 프롬프트에 붙이지 않고 `Read` 툴을 두는 것과 같은 이유다.

**툴 4종** (`session.ts`). 상태는 세션 클로저에 둔다 — `@ai-sdk/workflow`의 `toolsContext`는 "immutable로 다루라"는 계약인데, 그래프는 `apply_ops`가 남긴 것을 같은 루프의 다음 `read_graph`가 봐야 하는 가변 턴-상태다.

| 툴 | 역할 |
| --- | --- |
| `read_graph` | `summary`(id·타이밍·카메라 의도·수동 offset) / `full`(beat id가 필요할 때만) |
| `check_framing` | 샷이 피사체를 담는지, 화면의 몇 %인지 |
| `apply_ops` | `PatchOp[]`만 받는다. 원자적. **성공 시 전체 샷 프레이밍을 함께 반환** |
| `decline` | reason code + 한국어 문구 |

구조적 보장은 그대로다 — `apply_ops`의 입력 스키마에 `SceneGraph`가 들어갈 자리가 없고, 배치 원자성도 유지된다. **추가된 것은 거부된 배치를 보고 다시 시도하는 능력**이다.

#### 실측 (2026-08-07, `deepseek/deepseek-v4-flash-0731`)

```
LIVE-01  ok=true  batches=2  rejected=0  steps=4
         ops=[set_camera_framing, set_camera_move]
         inputTokens 27,482  cacheRead 20,096 (73%)
LIVE-03  1턴  inputTokens 27,476  cacheRead 25,600 (93%)
         2턴  inputTokens 19,610  cacheRead 18,304 (93%)
```

캐시가 실제로 붙는다 — 프리픽스가 안정적이라는 실증이다.

그리고 LIVE-01의 `appliedBatchCount: 2`가 이 설계의 핵심을 보여 준다. 모델의 마무리 문장:

> "첫 번째 샷을 wide에서 medium으로 더 가깝게 잡았고, **다가가는 이동으로 끝부분에서 피사체가 잘리지 않도록** 카메라 이동을 고정(static)으로 조정해 화면에 알맞게 담았습니다."

프레이밍을 바꾼 뒤 `apply_ops`가 돌려준 프레이밍 리포트에서 끝 포즈가 잘릴 것을 읽고, **스스로 두 번째 배치로 교정했다.** 단발 출력으로는 도달할 수 없는 동작이며, v0.1 카메라 결함과 같은 유형을 에이전트가 직접 잡은 사례다.

#### 알려진 거친 모서리

`Vec3`가 3-튜플이라 zod→JSON Schema 변환이 `minItems`/`maxItems` 없이 나온다 (`strict mode: "items" is 3-tuple…` 경고 다발). 모델에게 "정확히 3개"라는 제약이 전달되지 않으므로 잘못된 길이의 벡터가 올 수 있다. 우리 쪽 zod가 여전히 검증하므로 그 경우 툴 입력 오류가 되어 모델이 재시도하지만, 불필요한 왕복이다.

### `apps/web`이 해야 하는 배선

1. env: AI Gateway 자격 증명(`AI_GATEWAY_API_KEY` 또는 `vercel env pull`이 주는 `VERCEL_OIDC_TOKEN`), 선택적 `PREVIZ_AGENT_MODEL_ID`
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

### 실측 (2026-08-07, `deepseek/deepseek-v4-flash-0731`, AI Gateway)

`packages/agent/.env.test`에 게이트웨이 키를 두고 `pnpm --filter @previz/agent test:model` 실행. 총 429초.

| 하네스 | 결과 |
| --- | --- |
| 대표 프롬프트 (`plan_scene`) | **11/11 통과** — 프롬프트 10종 전부 구조적 통과. 릴리스 게이트 8/10 충족 |
| revision 시나리오 (단발 `revise_scene`) | **3/8 통과** |
| 에이전틱 루프 (`reviseSceneAgentic`) | **3/3 통과** |

단발 `revise_scene`의 실패 5건 내역:

- `RM-01`·`RM-02`·`RM-03` — `structured_output_failed: No object generated: response did not match schema.` 판별 유니온 구조화 출력을 이 모델이 안정적으로 못 낸다.
- `RM-06` — `TypeError: Cannot read properties of undefined (reading 'kind')`. **실제 결함**이며 이 실행이 아니었으면 못 잡았다 (아래).
- `RM-07` — "정확히 30초로 늘려줘"를 clamp에 맡기지 않고 `out_of_scope`로 거절했다. D-08은 축소를 코드가 하도록 정했는데 시스템 프롬프트의 "do not deliberately request an absurd value"가 모델을 자기검열로 밀었다. **모델 결함이 아니라 프롬프트와 D-08의 충돌**이므로 프롬프트 쪽을 손봐야 한다.

**핵심 대비** — 같은 모델이 단발 구조화 출력에서는 실패하는데 툴 호출 루프에서는 통과한다. 게이트웨이의 이 모델 엔트리가 `tool-use`만 명시하고 JSON-schema 지원은 언급하지 않는 것과 일치한다.

### 정면 비교 — 어느 경로가 릴리스 게이트를 넘는가

동일한 시나리오 세트(`tests/support/revision-scenarios.ts`)에 **동일한 judge**를 적용해 두 경로를 각각 측정했다. `ReviseSceneAgenticResult`가 `ReviseSceneResult`의 구조적 상위집합이라 judge를 그대로 재사용할 수 있어, 두 경로가 서로 다른 기준으로 채점될 여지가 없다.

| 경로 | 통과 | 게이트 (≥80%) |
| --- | --- | --- |
| 단발 `reviseScene` | **4/7 (57%)** | ❌ 미달 |
| 에이전틱 `reviseSceneAgentic` | **7/7 (100%)** | ✅ 통과 |

단발의 실패 3건은 전부 `structured_output_failed: No object generated: response did not match schema`였고, 그중 RM-01은 "카메라를 좀 더 가까이" — 에이전틱이 2배치 자기교정으로 처리한 바로 그 요청이다. 모델의 이해력이 아니라 **출력 메커니즘**의 문제라는 뜻이다.

에이전틱 쪽 상세 (거부 배치 0건, 캐시 히트 ~93%):

```
RM-01 batches=2 steps=4 cacheRead=18432/25830 ops=nudge_camera,nudge_camera
RM-02 batches=1 steps=3 cacheRead=17920/18953 ops=nudge_actor
RM-03 batches=1 steps=3 cacheRead=17920/19163 ops=set_shot_duration
RM-04 batches=2 steps=4 cacheRead=24576/26106 ops=set_camera_framing,set_camera_move,nudge_camera
RM-06 batches=1 steps=3 cacheRead=17920/19171 ops=set_shot_duration
RM-07 batches=1 steps=3 cacheRead=17920/19019 ops=set_shot_duration
RM-08 decline(out_of_scope)
```

**결정** — `apps/web`의 `reviseSceneWorkflow`는 `reviseSceneAgentic`을 호출한다. 새 라우트는 필요 없었다: `/api/studio/[projectId]/revise`가 이미 `revision_requested` 계측 → durable workflow 시작 → `runId` 반환을 하고 있고, 바뀐 것은 `runReviseSceneStep` 안의 호출 대상뿐이다.

**내구성 경계** — 이 루프(모델 왕복 3~4회) 전체가 `"use step"` **하나** 안에 있다. 중간에 죽으면 스텝이 처음부터 재생되며 세션이 `input.graph`에서 새로 만들어진다. 루프가 끝나기 전에는 아무것도 영속화되지 않으므로 재생이 op을 이중 적용할 수 없다 — 비용은 재소비된 토큰이지 오염된 상태가 아니다.

단발 `reviseScene`은 제거하지 않고 남겨 두었다. 게이트 수치가 모델별이므로, 모델을 바꿀 때 두 경로를 다시 비교할 수 있어야 한다.

### 빈 응답 크래시 (실측으로 발견, 수정됨)

`agent.stream()`은 **빈 완성**에 대해 예외를 던지지 않고 정상 resolve하면서 `result.output`을 `undefined`로 남긴다. 설치된 SDK로 확인한 결과 공백·산문·빈 배열·잘린 JSON은 전부 `No object generated: …`를 던져 기존 try/catch에 걸리고, **길이 0인 응답만** 이 경로로 샌다.

두 곳이 이를 무방비로 읽고 있었다.

- `revise-scene.ts` — `output.kind` → `TypeError: Cannot read properties of undefined (reading 'kind')`
- `plan-scene.ts` — `draft: result.output`이 그대로 `materialize()`로 흘러 `Cannot read properties of undefined (reading 'actors')`

둘 다 §6의 "어떤 경로로도 조용한 no-op으로 끝나지 않는다"를 가장 나쁜 방식으로 어긴다 — 호출자가 reason code와 한국어 문장 대신 예외를 받으므로 Studio에 설명이 아니라 죽은 화면이 뜬다. 각각 `structured_output_failed`로 반환하도록 고쳤고, `plan_scene` 쪽은 실패한 시도로 처리해 §3의 repair 패스가 여전히 한 번의 기회를 갖는다. 회귀 테스트 2종 추가.
