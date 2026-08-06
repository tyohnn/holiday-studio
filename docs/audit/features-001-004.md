# 감사 — F-PS-001 ~ F-PS-004 인수 조건 vs 구현

- 감사일: 2026-08-07
- 원본: Notion Features 데이터소스 (`collection://a63346da-c456-835a-992e-872dc97494ee`), 4개 페이지를 직접 fetch — `docs/specs/features.md`(미러)는 참고만 하고 판정 근거로 쓰지 않았다.
- 스펙 드리프트: 4개 기능 모두 Notion 원본 텍스트와 `docs/specs/features.md`의 해당 섹션을 대조한 결과 **드리프트 없음** — 인수 조건·상태 정의·이벤트·데이터 규칙 문구가 글자 단위로 일치한다. 미러는 현재 신뢰할 수 있는 상태다.
- 테스트 실행 결과(본 세션에서 직접 실행, read-only):
  - `packages/scene-graph`: 9 files, **92/92 통과**
  - `packages/previz-runtime`: 14 files, **79/79 통과**
  - `packages/agent`: 4 files, **27/27 통과** (`vitest.config.ts`)
  - `packages/agent` model 테스트: `tests-model/representative-prompts.test.ts` — **11/11 skipped** (환경에 `ANTHROPIC_API_KEY` 없음, `ANTHROPIC_BASE_URL`만 존재)
  - `apps/web`: 5 files, **40/40 통과** — 전부 `lib/**` 순수 함수 테스트. `apps/web/vitest.config.ts`는 `environment: "node"`로 고정되어 있고 주석에 "no jsdom/WebGL needed, so we deliberately don't reach for one here"라고 명시. `*.test.tsx` 파일은 0개, `@testing-library/*` 의존성도 없음 — 즉 컴포넌트(키보드 이벤트, DOM 포커스, 실제 렌더) 수준 테스트는 이 레포에 구조적으로 존재하지 않는다.
  - 레포 전체에 Playwright/e2e/CI 브라우저 인프라 없음(`find`로 확인) — 크로스브라우저 인수 조건은 애초에 테스트 대상이 아니다.

## 요약 표

| 기능 ID | 인수 조건 | 판정 | 근거(file:line 또는 테스트명) |
|---|---|---|---|
| F-PS-001 | 빈 값·과도한 범위·중복 제출이 안전하게 처리된다 | 부분 | `apps/web/app/actions.ts:48-55` 빈 값 처리 구현, 무테스트. 과도한 범위는 Compose 레이어에 입력 자체가 없음(agent/scene-graph에서만 clamp). 중복 제출은 UI만(버튼 `disabled`), 키보드 경로는 가드 없음 |
| F-PS-001 | 키보드로 제출 가능하다 | 부분 | `compose-panel.tsx:52-56` Cmd/Ctrl+Enter 구현. 테스트 없음(jsdom/testing-library 자체가 apps/web에 없음) |
| F-PS-001 | 제출 후 프로젝트 id가 생성된다 | 부분 | `actions.ts:60-68,81` 구현. id 생성 자체는 `packages/storage/tests/projects.test.ts` (`"F-PS-010 · creates a project owned by the given session..."`, `result.value.id` 검증)로 하위 레이어에서만 검증됨. `createProjectFromPrompt` 자체를 부르는 테스트 없음 |
| F-PS-002 | 대표 프롬프트 10개 중 8개 이상 valid output이다 | 검증불가 | `packages/agent/tests-model/representative-prompts.test.ts` — 실제 모델 호출, `ANTHROPIC_API_KEY` 없어 11/11 skipped |
| F-PS-002 | invalid graph는 runtime에 전달되지 않는다 | 충족 | `packages/agent/tests/plan-scene.test.ts:130-139` `"F-PS-002 인수 조건 · invalid graph는 런타임에 전달되지 않는다"` (`"graph" in result === false` 확인) + `packages/scene-graph/src/materialize.ts` ok:false에 graph 필드 없음 |
| F-PS-002 | 동일 입력에 안정적인 범위·구조를 생성한다 | 충족 | `packages/scene-graph/tests/materialize.test.ts:45-49` `"F-PS-002 · 동일 입력에 안정적인 범위·구조를 생성한다"` (`materialize()` 두 번 호출 `toEqual`) |
| F-PS-002 | 실패 원인을 사용자 메시지와 운영 reason code로 분리한다 | 충족 | `packages/agent/tests/reason-codes.test.ts:15-27` (`failure.userMessage`가 `"operator detail"`을 포함하지 않음을 6개 reason code 전체에서 확인) |
| F-PS-003 | 고정 fixture 3개가 동일하게 재생된다 | 충족 | `packages/previz-runtime/tests/fixtures.test.ts` (스냅샷, 15 tests) + `tests/determinism.test.ts` (`toStrictEqual`, 6 tests) |
| F-PS-003 | 샷 전환과 action 타이밍이 graph와 일치한다 | 충족 | `tests/shot-boundaries.test.ts:10-26` + `tests/beat-timing.test.ts:7-59` — 실제 `startSec`/`durationSec` 값 대조 |
| F-PS-003 | 최신 Chrome·Safari 핵심 흐름을 통과한다 | 검증불가 | 레포에 Playwright/e2e 인프라 자체가 없음. 실제 Chrome/Safari + WebGL 컨텍스트 필요 |
| F-PS-003 | 오류가 프로젝트 데이터를 손상시키지 않는다 | 부분 | `tests/no-mutation.test.ts:14-24`는 happy-path만(`evaluate()` 13회 호출 후 graph 불변). `evaluate.ts`/`timeline.ts`가 던지는 예외 경로, `canvas-error-boundary.tsx`는 무테스트. "에셋 fallback" 조항은 애초에 외부 에셋 로딩 코드가 없어 자명 |
| F-PS-004 | cursor, 현재 샷, 3D frame이 동기화된다 | 부분 | 상태 로직(`shotIndexAtTime` 공유)은 `apps/web/tests/timeline.test.ts:16-27` + `previz-runtime/tests/shot-boundaries.test.ts`로 검증. `use-studio-clock.ts`↔`StudioShell`↔캔버스 실제 배선과 3D 렌더 동기화는 무테스트/검증불가 |
| F-PS-004 | 끝에서 다시 재생할 수 있다 | 부분 | `resolvePlayStartTime` 순수함수는 `apps/web/tests/timeline.test.ts:83-96` 4개 테스트로 검증. 이를 실제로 호출하는 `use-studio-clock.ts:60-66`의 `play()`/`tick()`은 무테스트 |
| F-PS-004 | 키보드 조작과 명확한 focus 상태를 제공한다 | 검증불가 | 네이티브 `<button>`/`Slider`(base-ui) 내장 키보드 지원 + `focus-visible:ring-*` 클래스만 존재(구현 증거). 컴포넌트 테스트 인프라(jsdom/testing-library) 자체가 apps/web에 없어 자동 검증 불가. 실브라우저 또는 신규 컴포넌트 테스트 필요 |

## F-PS-001 · Prompt Composer

**인수 조건 (Notion 원본, 드리프트 없음):**
1. 빈 값·과도한 범위·중복 제출이 안전하게 처리된다.
2. 키보드로 제출 가능하다.
3. 제출 후 프로젝트 id가 생성된다.

- **빈 값**: `apps/web/app/actions.ts:48-55`가 `prompt.length < MIN_PROMPT_LENGTH`(=1)일 때 한국어 오류 메시지와 예시를 담은 `ComposeActionState`를 반환한다. 코드는 실재하지만 `createProjectFromPrompt`를 직접 호출하는 테스트가 리포에 전혀 없다(`apps/web/tests/`에 compose 관련 파일 없음 — `invite`, `scene-source`, `scene-workflow`, `session`, `timeline`뿐).
- **과도한 범위**: Compose 패널 자체에는 duration/shot/actor 수를 입력하는 필드가 없다(prompt textarea만 존재, `example-prompts.ts` 참고). "과도한 범위" 처리는 실제로는 다운스트림인 agent/scene-graph의 `clamp.ts`가 담당하며, 이는 `packages/scene-graph/tests/clamp.test.ts`로 잘 테스트되어 있다 — 그러나 그건 F-PS-002의 책임이지 F-PS-001 컴포저 자체의 검증은 아니다. 프롬프트 최대 길이 제한도 `actions.ts`에 없다.
- **중복 제출**: `compose-panel.tsx:108`에서 제출 버튼은 `disabled={isPending}`으로 막힌다. 그러나 같은 파일 `:52-56`의 Cmd/Ctrl+Enter 핸들러는 `isPending` 체크 없이 `event.currentTarget.form?.requestSubmit()`을 무조건 호출한다 — 키보드 경로로 중복 제출이 가능해 보인다(React `useActionState`가 자체적으로 직렬화할 수도 있으나 이를 확인하는 테스트가 없다). 서버 액션(`actions.ts`) 쪽에도 idempotency 키나 dedupe 로직이 없다.
- **키보드 제출**: 구현은 존재(`compose-panel.tsx:52-56`)하지만 apps/web에는 jsdom도 `@testing-library/*`도 없고(`apps/web/vitest.config.ts`가 `environment: "node"`로 고정, `*.test.tsx` 파일 0개), 이 핸들러를 시뮬레이션하는 테스트가 전혀 없다.
- **프로젝트 id 생성**: `actions.ts:60-68`이 `store.createProject(...)`를 호출하고 `:81`에서 `redirect(/studio/${project.id}...)`한다. id 생성 자체는 `packages/storage/tests/projects.test.ts:36-53`(`"F-PS-010 · creates a project owned by the given session, defaulting status to draft"`, `expect(result.value.id).toBeTruthy()`)로 실제 로컬 Supabase에 대해 통과 확인됨 — 다만 이 테스트는 F-PS-010 태그이고 storage 레이어를 직접 부른다. F-PS-001의 실제 서버 액션(`createProjectFromPrompt`) 경로 자체를 통합 테스트한 것은 없다.

## F-PS-002 · Scene Planning Agent & Validator

**인수 조건 (Notion 원본, 드리프트 없음):**
1. 대표 프롬프트 10개 중 8개 이상 valid output이다.
2. invalid graph는 runtime에 전달되지 않는다.
3. 동일 입력에 안정적인 범위·구조를 생성한다.
4. 실패 원인을 사용자 메시지와 운영 reason code로 분리한다.

- **8/10 프롬프트**: `packages/agent/tests-model/representative-prompts.test.ts`는 실제 `planScene()`을 실제 모델로 호출하도록 설계되어 있고, `ANTHROPIC_API_KEY`가 없으면 자체적으로 skip한다. 이 세션에서 `npx vitest run --config vitest.model.config.ts`를 실행한 결과 **11/11 skipped**(네트워크 호출 없이). 즉 이 인수 조건을 검증할 하네스는 존재하지만, 실 API 키가 있는 환경에서만 돌릴 수 있다. `plan-scene.test.ts`의 mock 모델 기반 테스트들은 파이프라인 제어 흐름(1회 repair, dangling reference 처리, clamp report)을 검증하지만, 스크립트된 mock은 항상 테스트가 지시한 대로만 응답하므로 "실제 10개 대표 프롬프트 중 8개가 valid"라는 주장 자체를 증명할 수 없다.
- **invalid graph가 runtime에 전달되지 않음**: `packages/agent/tests/plan-scene.test.ts:130-139`의 `"F-PS-002 인수 조건 · invalid graph는 런타임에 전달되지 않는다 — a failed plan never returns a \`graph\` field"`가 `result.ok === false`이고 `"graph" in result === false`임을 직접 검증한다. `packages/scene-graph/src/materialize.ts`의 실패(`ok:false`) 유니온 타입에는 애초에 `graph` 필드가 없어 타입 레벨에서도 강제된다. `apps/web/lib/studio/scene-workflow.ts:104-124`도 `result.ok`일 때만 `persistVersion`을 호출하며, apps/web 어디에도 검증을 우회해 직접 `SceneGraph`를 구성하는 코드가 없음을 grep으로 확인.
- **동일 입력 → 안정적 결과**: `packages/scene-graph/tests/materialize.test.ts:45-49`의 `"F-PS-002 · 동일 입력에 안정적인 범위·구조를 생성한다"`가 같은 draft로 `materialize()`를 두 번 호출해 `toEqual`로 완전 동일함을 확인한다. `materialize()`는 순수 함수이고 clamp 상한(`MAX_SHOTS=3` 등)은 고정 상수다. 단, 이는 결정론적(비-LLM) 절반만 증명한다 — LLM draft 생성 단계 자체의 안정성은 별도 문제이며 대표 프롬프트 테스트(위 항목, 검증불가)의 영역이다.
- **사용자 메시지 vs 운영 reason code 분리**: `packages/agent/src/reason-codes.ts`의 `AgentFailure` 타입이 `reasonCode`/`operatorMessage`("Never shown to the end user" 주석)/`userMessage`(한국어)를 분리하고, `packages/agent/tests/reason-codes.test.ts:15-27`이 6개 reason code 전부에서 `failure.userMessage`가 operator detail 문자열을 포함하지 않음을 실제로 assert한다(이름만 그럴싸한 테스트가 아니라 실제 누출 검사).

## F-PS-003 · 3D Previz Runtime

**인수 조건 (Notion 원본, 드리프트 없음):**
1. 고정 fixture 3개가 동일하게 재생된다.
2. 샷 전환과 action 타이밍이 graph와 일치한다.
3. 최신 Chrome·Safari 핵심 흐름을 통과한다.
4. 오류가 프로젝트 데이터를 손상시키지 않는다.

- **고정 fixture 3개 동일 재생**: `packages/previz-runtime/tests/fixtures.test.ts`가 `alley-encounter`/`single-actor-monologue`/`max-bounds` 3개 fixture × 5개 시점에서 `evaluate()` 결과를 스냅샷으로 고정(15 tests). `tests/determinism.test.ts`는 동일 `t`를 두 번 호출해 `toStrictEqual`, 호출 순서 무관성까지 확인(6 tests). 전체 79/79 통과 확인.
- **샷 전환·타이밍 일치**: `tests/shot-boundaries.test.ts`가 `alley-encounter`/`max-bounds`의 `t=3`,`t=6` 경계 직전/정확/직후에서 `shotIndex`가 graph의 `startSec`와 일치함을 확인. `tests/beat-timing.test.ts`는 beat 시작/끝의 `activeAction`/`actionProgress`, beat 간 핸드오프, beat 공백 구간의 idle 낙하, crossfade 창 안에서의 activeAction까지 graph의 실제 `startSec`/`durationSec`와 대조하는 실질적 검증이다.
- **최신 Chrome·Safari**: 레포 전체에 Playwright/e2e 설정, `.github/workflows`가 없음(확인됨). 현재 세션의 인앱 브라우저는 document가 `hidden` 상태로 유지되어 WebGL이 그려지지 않아 스크린샷으로도 증명 불가. 실제 Chrome + Safari(WebKit)에서 WebGL 컨텍스트를 띄운 수동 검증 또는 Playwright(webkit+chromium) e2e 실행 로그가 필요.
- **오류가 프로젝트 데이터를 손상시키지 않음**: 구조적으로는 안전하다 — `evaluate()`는 입력을 읽기만 하고, `tests/no-mutation.test.ts:14-24`가 3개 fixture 각각에서 `evaluate()` 13회 호출 후 graph가 `toStrictEqual`로 불변임을 확인한다. 하지만 이건 전부 happy path다. `evaluate.ts:49`(`"evaluate: scene graph has no shots"`)와 `timeline.ts:115`(`"timeline: no segment resolved..."`)가 실제로 던질 수 있는 예외 경로에 대해, 에러를 유발한 뒤 graph가 그대로인지 확인하는 테스트는 없다. `apps/web/components/studio/canvas-error-boundary.tsx`는 테스트 파일 자체가 없다(코드 리뷰상 `componentDidCatch`가 상태만 세팅하고 storage에 아무것도 쓰지 않는 것은 확인했지만 이는 코드 리딩이지 테스트 증거가 아니다). "에셋 로드 실패 → fallback primitive" 조항은 `PropMesh.tsx`/`ActorRig.tsx`에 애초에 외부 에셋(GLTF 등) 로딩 코드가 없어(`useGLTF`/`useLoader` grep 0건) 자명하게 참이지만 이 역시 테스트되지 않았다.

## F-PS-004 · Shot Timeline & Playback

**인수 조건 (Notion 원본, 드리프트 없음):**
1. cursor, 현재 샷, 3D frame이 동기화된다.
2. 끝에서 다시 재생할 수 있다.
3. 키보드 조작과 명확한 focus 상태를 제공한다.

- **cursor/현재 샷/3D frame 동기화**: `apps/web/lib/studio/timeline.ts:15-22`가 `@previz/previz-runtime`의 `shotIndexAtTime`/`totalDurationFromShots`를 그대로 재수출해 `evaluate()`(3D 프레임 계산)와 동일한 함수를 `shot-timeline.tsx:53`의 `currentShotIndex` 계산에 사용한다 — 구조적으로 드리프트가 발생하기 어렵다. 이 상태-도출 로직은 `apps/web/tests/timeline.test.ts:16-27`과 `previz-runtime/tests/shot-boundaries.test.ts`로 잘 테스트되어 있다. 그러나 실제 배선 — `StudioShell`이 동일한 `clock.t`를 `PreviewCanvasPanel`과 `ShotTimeline`에 전달하는 부분(`studio-shell.tsx:107,126,144`) — 과 `use-studio-clock.ts` 자체는 테스트가 하나도 없다(`find`/`grep`으로 확인, `use-studio-clock*.test.*` 파일 없음). 3D 캔버스가 실제로 동기화되어 보이는지는 실브라우저 렌더가 필요해 검증불가 영역이고, 상태 로직 절반만 테스트되어 있어 종합 판정은 부분.
- **끝에서 다시 재생**: `resolvePlayStartTime`(`apps/web/lib/studio/timeline.ts:46-48`)은 `apps/web/tests/timeline.test.ts:83-96`의 4개 테스트(`"pressing play exactly at the end restarts from 0"` 등)로 순수 함수 레벨에서 잘 검증된다. 하지만 이 함수를 실제로 호출하는 `use-studio-clock.ts:60-66`의 `play()`(그리고 `elapsed >= durationSec`에서 `playing=false`로 전환하는 `tick()`)는 어떤 테스트도 건드리지 않는다 — 순수 로직은 옳다고 검증됐지만, 그 로직이 실제 재생 상태 머신에 올바르게 연결됐는지는 미검증.
- **키보드 조작·명확한 focus 상태**: `shot-timeline.tsx`에는 자체 `onKeyDown`/`onKeyUp` 핸들러가 없다(grep 확인) — 키보드 지원은 네이티브 `<button>`(전송 컨트롤, 샷 세그먼트 버튼)과 `packages/ui/src/components/slider.tsx`(base-ui `Slider`)의 내장 화살표 키 처리에 위임되어 있다. focus-visible 스타일(`Button`의 `focus-visible:ring-3`, `Slider` thumb의 `focus-visible:ring-4`)도 존재한다 — 구현 증거는 있다. 그러나 apps/web에는 `*.test.tsx` 파일이 0개, `@testing-library/*` 의존성도 없고, `vitest.config.ts`가 "no jsdom/WebGL needed, so we deliberately don't reach for one here"라고 명시적으로 jsdom을 배제하고 있어 키 입력 시뮬레이션이나 `document.activeElement`/focus-ring 클래스 확인 테스트가 구조적으로 존재할 수 없다. 실브라우저 검증 또는 (아직 없는) jsdom+testing-library 컴포넌트 테스트가 필요.

## 갭

발견된 부분/미충족/검증불가 항목을 릴리즈 조건을 위협하는 정도가 큰 순서로 정렬했다. 4개 기능 모두 "미충족"(완전 미구현)은 없었다 — 전부 구현은 존재하고, 테스트 커버리지 또는 이 환경의 검증 한계가 문제다.

1. **F-PS-002 · 대표 프롬프트 10개 중 8개 이상 valid output (검증불가)** — 이 기능의 핵심 성공 지표를 증명할 하네스(`tests-model/representative-prompts.test.ts`)는 존재하지만 이 세션·이 환경에는 `ANTHROPIC_API_KEY`가 없어 11/11 skip으로 끝난다. 실 API 키가 있는 환경(CI 등)에서 최소 1회 실행되어 실제 8/10 통과를 확인하기 전까지는, F-PS-002의 릴리즈 여부를 결정할 가장 중요한 숫자가 미지수다.
2. **F-PS-001 · 키보드 제출 & 중복 제출 방지 (부분)** — 키보드 경로(Cmd/Ctrl+Enter)가 `isPending` 가드 없이 폼을 강제 제출할 수 있는 코드 구조이고, 이를 검증할 컴포넌트 테스트 인프라(jsdom/testing-library) 자체가 apps/web에 없다. 서버 액션에도 idempotency 로직이 없어, 실제로 중복 프로젝트가 생성될 가능성을 코드 레벨에서 배제하지 못했다.
3. **F-PS-004 · 키보드 조작 및 focus 상태 (검증불가)** — 구현(네이티브 요소 + focus-visible 클래스)은 있지만 apps/web은 jsdom을 명시적으로 배제하고 있어 이 인수 조건을 자동화로 검증할 방법이 현재 구조상 없다. 다른 세 기능과 달리 "테스트를 못 돌렸다"가 아니라 "테스트할 인프라 자체가 없다"는 더 근본적인 갭이다.
4. **F-PS-003 · 최신 Chrome·Safari 핵심 흐름 (검증불가)** — 크로스브라우저 e2e 인프라(Playwright 등)가 레포에 전혀 없다. 3D previz라는 기능의 핵심 약속(브라우저에서 실제로 그려짐)을 자동으로 증명할 수단이 없다.
5. **F-PS-003 · 오류가 프로젝트 데이터를 손상시키지 않는다 (부분)** — happy-path 불변성만 테스트됨. `evaluate.ts`/`timeline.ts`의 실제 예외 경로와 `canvas-error-boundary.tsx`는 미검증.
6. **F-PS-004 · cursor/현재 샷/3D frame 동기화, 끝에서 재생 (부분)** — 순수 함수(`shotIndexAtTime`, `resolvePlayStartTime`)는 잘 테스트되어 있으나, 이를 실제로 호출·연결하는 `use-studio-clock.ts`와 `StudioShell` 배선은 테스트가 전무하다.
7. **F-PS-001 · 프로젝트 id 생성 (부분)** — id 생성 자체(storage 레이어)는 잘 테스트되어 있으나, F-PS-001의 실제 진입점인 `createProjectFromPrompt` 서버 액션을 직접 부르는 테스트가 없다.
