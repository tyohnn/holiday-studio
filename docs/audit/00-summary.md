# Previz Studio v0.1 — 요구사항 충족 감사 (통합)

| Field | Value |
| --- | --- |
| 감사 대상 | Notion [제품 기획 · 기능 명세](https://app.notion.com/p/paxhumana/3b4346dac45680b1ab31e370341ddc40) — Features 11, User Story 10, Pages 4, IA, Release `REL-PS-001`, PRD `PRD-PS-001` |
| 방법 | Notion 원본을 다시 읽고 코드·테스트와 대조. 인수 조건마다 코드와 **단언**을 둘 다 찾기 전에는 미충족으로 간주. |
| 날짜 | 2026-08-07 |
| 상세 | [`features-001-004`](./features-001-004.md) · [`features-005-008`](./features-005-008.md) · [`features-009-011-and-release`](./features-009-011-and-release.md) · [`user-stories-and-screens`](./user-stories-and-screens.md) |

**드리프트 없음** — `docs/specs/` 미러가 Notion 원본과 일치한다.

---

## 한 줄 요약

**제작 루프의 입력 절반은 실제로 이어져 있고, 출력 절반은 UI에 연결돼 있지 않다.**

`compose → 생성 → 자연어 수정 → 버전 → 복원`은 동작한다. `export / share / 다시 열기`는 백엔드가 전부 구현·테스트돼 있지만 **앱에서 도달할 수 없다.** 그리고 이 알파의 성패를 판정할 계측이 통째로 없다.

---

## 갭 (위협 순)

### G-1. Analytics가 존재하지 않는다 — 알파를 판정할 수 없다 · `F-PS-011`

이벤트 이름 14종이 코드베이스에 **0건**, 분석 SDK도 없음. 단독 갭이 아니라 **릴리스 게이트 전체의 전제**다.

- 첫 preview P50 90초 / P95 180초 → 측정 불가
- revision 성공률 80% → 측정 불가
- Go 기준 3종(60% 첫 재생 / 50% 수정 2회 / 40% export·share) → 측정 불가

관찰 테스트를 시작하기 전에 반드시 있어야 한다. 없으면 5명을 불러도 남는 게 없다.

### G-2. Export가 앱에 없다 · `F-PS-008` `US-PS-008`

`packages/previz-runtime/src/capture/`의 인코더는 잘 만들어져 있고 테스트도 충실한데, `apps/web`이 `/capture`를 **한 번도 import하지 않는다.** 버튼·진행률·상태 머신(`idle/queued/rendering/ready/failed/expired`) 전부 부재.

### G-3. Share가 앱에 없다 · `F-PS-009` `US-PS-009` `PG-PS-004`

`createShare`/`resolveShare`/`revokeShare`는 스토리지 통합 테스트로 검증됨. 그런데 `apps/web`에 호출자가 **0건**이고, `/s/[token]`은 **토큰과 무관하게 항상 "잘못된 링크"를 렌더**한다. Studio에 공유 생성 UI도 없다.

### G-4. My Works가 저장소와 끊겨 있다 · `F-PS-010` `US-PS-010` `PG-PS-003`

`listProjects`(정렬·소유권 스코핑 검증됨) 호출자 0건. `/works`는 실제 데이터와 무관하게 항상 빈 상태. `deleteProject`는 아예 없고, 프로젝트 `status`(`draft/ready/failed`)가 생성 이후 **한 번도 갱신되지 않는다**.

> G-2\~G-4의 공통 원인: `studio-shell.tsx`에 **Actions 영역 자체가 없다.** Preview·Timeline·Chat만 있고 Export·Share의 진입점이 컴포넌트 트리에 존재하지 않는다.

### G-5. 대표 프롬프트 8/10이 한 번도 실행되지 않았다 · `F-PS-002`

하네스는 있으나 `ANTHROPIC_API_KEY`가 없어 11개 전부 스킵(직접 실행 확인). 이 파이프라인의 **가장 중요한 성공 지표가 미측정**이다. 환경 문제이므로 키가 있는 곳에서 `pnpm --filter @previz/agent test:model`로 돌려야 한다.

### G-6. `revise_scene`은 실제 모델로 테스트된 적이 없다 — 키가 있어도 · `F-PS-005`

`plan_scene`에는 대표 프롬프트 하네스가 있는데 **`revise_scene`에는 대응 스위트가 없다.** 현재 revision 테스트는 전부 손으로 쓴 `PatchOp[]`이나 스크립트된 가짜 모델을 먹인다. 즉 "카메라를 좀 더 가까이"에서 모델이 올바른 op를 **추론하는지**는 검증된 적이 없는데, AC1이 묻는 건 정확히 그것이다. 이건 환경 탓이 아니라 **부재**다.

### G-7. UI 인수 조건을 테스트할 수단이 없다 · `F-PS-001` `F-PS-004`

`apps/web`의 vitest가 Node 환경이고 jsdom·`@testing-library/*`가 레포에 없으며 `*.test.tsx`가 0건. 키보드 조작·포커스·중복 제출 같은 인수 조건이 "미검증"이 아니라 **검증 불가능**하다. e2e(Playwright)도 없어 "Chrome·Safari에서 재생된다"는 릴리스 조건 역시 검증 수단이 없다.

`AGENTS.md`는 인수 조건 기반 TDD를 강제하는데 UI 계층에는 그 도구가 없다 — 규율과 도구가 어긋나 있다.

### G-8. MP4가 재생 가능하다는 증거가 없다 · `F-PS-008`

테스트의 가짜 `VideoEncoder`가 `(timestamp + i) % 256` 합성 바이트를 낸다. 컨테이너는 유효하지만 **디코드 불가능한 페이로드**이고 단언은 `blob.size > 0` 하나뿐. 어떤 층에서도 실제 재생을 확인하지 않는다. 또한 `MediaRecorder` 폴백은 webm이므로 AC 문구("MP4")를 문자 그대로는 만족하지 않는다 — 의도된 트레이드오프지만 명시가 필요하다.

### G-9. 실제 결함 (작지만 인수 조건 위반)

| # | 내용 | 근거 |
| --- | --- | --- |
| a | Compose의 `⌘/Ctrl+Enter`가 `isPending` 가드 없이 `requestSubmit()` 호출. 버튼만 `disabled`라 **키보드로 중복 제출 가능**. 서버 멱등성도 없음 | `US-PS-001` 중복 제출 방지 |
| b | `actor.id` 중복을 막는 validator 검사 없음 (I-11은 `colorTag.key`만 확인) | `F-PS-006` "actor id 고유" |
| c | `restoreVersionAction` 서버 액션 무테스트 (하부 `store.restoreVersion`만 검증됨) | `F-PS-007` |
| d | blocking op(`move_actor`/`nudge_actor`/`face_actor`)이 스키마 왕복만 테스트, 위치·회전 계산 미검증 | `F-PS-005` |

---

## 잘 된 것 (감사가 확인)

기록해 둘 가치가 있다 — 다시 만들 필요가 없는 부분이다.

- **append-only가 애플리케이션 신뢰가 아니라 DB로 강제된다.** 테스트가 스토어를 우회해 raw `UPDATE`/`DELETE`를 실제로 시도하고 거부되는 것을 확인한다. 소유자 외 복원 차단도 실제 DB로 검증.
- **패치 최소성이 구조로 보장된다.** `PatchOp` 유니온에 `actor.id`를 쓰는 op가 아예 없고, 카메라만 고친 패치가 배우·소품·beat를 바이트 단위로 건드리지 않는 것을 단언한다.
- **접근성이 주석이 아니라 구현이다.** 색 스와치 안에 "A"/"B" 텍스트, 스크린리더용 접두사, 3D 리그의 빌보드 라벨까지 색 단독 전달을 피한다.
- **결정론 경계가 지켜진다.** 순수 층에 React·three·시계·난수가 0건이고, 47개 테스트가 WebGL 없이 `evaluate`를 직접 호출한다.

---

## 처리 순서 (제안)

| 순위 | 항목 | 이유 |
| --- | --- | --- |
| P0 | G-1 Analytics | 다른 모든 게이트의 전제. 관찰 테스트 전에 필수 |
| P0 | G-2·G-3·G-4 출력 UI | 루프의 절반이 사용자에게 존재하지 않음 |
| P1 | G-7 테스트 인프라 | 이게 없으면 P0 작업도 인수 조건으로 검증 못 함 |
| P1 | G-9 실제 결함 | 작고 확실한 인수 조건 위반 |
| P1 | G-6 revise 실모델 스위트 | 키 없이도 **작성**은 가능. 존재하지 않는 게 문제 |
| P2 | G-5·G-8 | 키·실브라우저 필요. 환경을 갖춘 뒤 실행 |
