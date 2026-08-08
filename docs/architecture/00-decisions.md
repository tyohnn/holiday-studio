# Previz Studio v0.1 — 구현 결정 기록

| Field | Value |
| --- | --- |
| Scope | Release `REL-PS-001` (Previz Studio v0.1 — Closed Alpha) |
| Source of truth | Notion PRD `PRD-PS-001`, ADR `ADR-PS-001`, 릴리스 `REL-PS-001` |
| Local mirror | [`docs/specs/`](../specs/) |
| Last updated | 2026-08-06 |

이 문서는 PRD의 **미결정 사항**과 “Spike 전 비확정” 스택을 구현 가능한 수준으로 확정한다.
Notion ADR을 대체하지 않는다 — 엔지니어링 레벨 결정만 담는다. 확정이 바뀌면 여기부터 고친다.

---

## D-01. 인증: 첫 preview 전 로그인 없음

**결정** — 익명 세션으로 생성·재생까지 간다. 로그인은 v0.1에 없다.

- 브라우저에 `httpOnly` 세션 쿠키(`ps_sid`)를 발급하고 프로젝트를 세션에 귀속한다.
- Closed alpha 게이트는 로그인이 아니라 **초대 코드**(단일 서버 사이드 검증, 쿠키에 기록)로 처리한다.
- My Works = “이 세션이 만든 프로젝트 목록”. 기기 간 동기화는 v0.1 비목표이며 UI에 명시한다.

**근거** — PRD 목표는 “첫 방문 3분 내 재생”이고, 위험 요소에 “인증·공유가 핵심 제작 루프보다 먼저 복잡해질 수 있다”가 명시돼 있다. 로그인 벽은 activation 지표(첫 preview P50 90초)를 직접 훼손한다.

**트레이드오프** — 쿠키를 지우면 프로젝트 접근이 끊긴다. 완화: 프로젝트 생성 시 **소유자 복구 링크**(project id + owner token)를 Studio에서 복사 가능하게 노출한다.

---

## D-02. MP4: 클라이언트 캡처 (deterministic frame-stepped)

**결정** — 서버 렌더 없이 브라우저에서 WebCodecs로 인코딩한다.

- 플레이어를 **결정론적**으로 설계한다 → `render(sceneGraph, tSeconds)`가 항상 같은 프레임을 만든다 (D-04).
- Export는 실시간 재생 캡처가 아니라 **오프라인 프레임 스테핑**: `t = 0, 1/fps, 2/fps …`로 렌더 → `VideoFrame` → `VideoEncoder(avc1)` → MP4 muxing.
- 규격: 9:16, `1080x1920`, 24fps, 무음.
- Fallback: `VideoEncoder` 미지원 시 `MediaRecorder`(webm) 실시간 캡처로 낮추고 UI에 포맷을 표기한다. Safari 실패 시 사용자에게 Chrome을 안내한다.

**근거** — v0.1 상한이 15초·3샷·2배우라 클라이언트 인코딩 부담이 작다. 서버 렌더(headless GPU)는 인프라 비용과 스파이크 비용이 루프 검증보다 앞서게 된다. PRD 위험 “브라우저 MP4 export가 기기별로 불안정” 은 fallback + 브라우저 매트릭스 테스트로 관리한다.

**검증 조건** — Chrome/Safari 최신 버전에서 15초 클립 export가 성공하고 재생돼야 한다 (릴리스 조건).

---

## D-03. Scene graph가 SSOT이고, 에이전트는 픽셀이 아니라 **구조 데이터**를 만든다

**결정** — [`01-scene-graph.md`](./01-scene-graph.md)의 스키마가 계약이다.

- 에이전트 출력은 반드시 스키마 검증을 통과한다. 통과 못 하면 저장하지 않는다.
- 수정은 전체 재생성이 아니라 **도메인 패치 op** 목록으로 표현한다.
- 버전 히스토리 = `(scene graph 스냅샷, 적용된 patch ops, 사용자 발화)`의 append-only 목록.

---

## D-04. 플레이어는 결정론적 · 시간 구동

**결정** — 3D 런타임에 물리·난수·프레임 의존 상태를 두지 않는다.

- 유일한 입력은 `(sceneGraph, t)`. 애니메이션은 절차적 함수(걸음 사이클 등)로 `t`에서 직접 계산한다.
- 난수가 필요하면 `sceneGraph.id` 기반 시드 PRNG만 쓴다.
- 이 성질이 D-02(오프라인 캡처)와 스냅샷 테스트를 동시에 가능하게 한다.

---

## D-05. 스택

| 레이어 | 선택 | 비고 |
| --- | --- | --- |
| 모노레포 | Turborepo + pnpm workspace | 사용자 지정 |
| 웹 | Next.js 16.3 App Router + shadcn/ui | 사용자 지정 preset |
| 3D | React Three Fiber / three.js | PRD 후보 그대로 |
| 에이전트 | AI SDK `WorkflowAgent` (`@ai-sdk/workflow`) | `ADR-PS-001` 채택 결정 |
| 모델 | Claude (AI Gateway 경유) | 구조화 출력 품질 우선 |
| 저장소 | Supabase (로컬은 도커), 스키마는 마이그레이션만 | D-06 |
| 테스트 | vitest (단위·계약) + Playwright (e2e), 인수 조건 기반 TDD | D-10 |
| Export | WebCodecs (클라이언트) | D-02 |

`cacheComponents`는 v0.1에서 **켜지 않는다**. Studio는 거의 전부 동적이고, 지금 켜면 라우트 정리 비용이 제작 루프 검증보다 앞선다. Share viewer가 트래픽을 받기 시작하면 재검토한다.

---

## D-06. 저장소는 Supabase, 로컬은 도커, 스키마는 마이그레이션만

**결정** — DB는 Supabase로 확정한다. 개발은 **로컬 도커 스택**에서 하고, 스키마는 **오직 `supabase/migrations/`**로만 바꾼다. (`AGENTS.md` 개발 규율)

> 이 항목은 한 번 뒤집혔다. 처음엔 "자격 증명 대기를 피하려고 로컬 파일 드라이버로 시작"이었으나, 로컬 도커 Supabase가 그 문제를 이미 해결한다 — 자격 증명 없이 진짜 Postgres가 돈다. 임시 파일 드라이버는 순수 폐기 비용이었다.

- 로컬 실행: `supabase start` (도커). 개발 중 원격 프로젝트에 붙지 않는다.
- 마이그레이션이 유일한 진실. `supabase db reset`으로 빈 DB에서 현재 스키마가 재현되지 않으면 머지 불가.
- RLS는 기본 켬. 테이블을 추가하면 정책을 같은 마이그레이션에 넣는다.
- 앱은 여전히 얇은 리포지토리 레이어(`@previz/storage`)를 통해 접근한다 — Supabase 클라이언트를 라우트·컴포넌트에 흩뿌리지 않는다. 이는 드라이버 교체용이 아니라 **쿼리를 한곳에 모아 테스트 가능하게** 하려는 것이다.

```
ProjectStore
  createProject(input) -> Project
  getProject(id) -> Project | null
  listProjects(sessionId) -> Project[]
  appendVersion(projectId, version) -> Version
  listVersions(projectId) -> Version[]
  createShare(projectId, versionId) -> ShareToken
  revokeShare(token)
  resolveShare(token) -> { project, version } | null
```

`SceneGraph`는 `jsonb` 컬럼에 통째로 저장한다. 그래프를 관계형으로 쪼개면 스키마가 계약과 이중으로 관리되고, 15초짜리 그래프는 작다. 쿼리 대상이 되는 값(제목, 갱신 시각, 공유 토큰, 소유 세션)만 컬럼으로 승격한다.

`scene_versions`의 append-only는 **트리거로 DB가 강제**한다. 애플리케이션 규율로만 두면 언젠가 깨진다. `origin`은 discriminant(`generate|revise|restore`)만 CHECK로 막고 나머지 페이로드 검증은 `@previz/scene-graph`에 맡긴다 — 불변식을 SQL에 복제하면 진실이 둘이 된다.

**썸네일 컬럼은 두지 않는다** (F-PS-010 “썸네일” 요구). 런타임이 결정론적이므로(D-04) My Works는 최신 버전의 `graph`로 `t = 0` 프레임을 그 자리에서 렌더하면 된다. 이미지 저장·업로드·무효화 파이프라인이 통째로 사라지고, 썸네일이 그래프와 어긋날 수 없다. 목록 성능이 실제로 문제가 되면 그때 캐시를 넣는다.

---

## D-10. 인수 조건 기반 TDD

**결정** — 기능 명세와 유저 스토리의 **인수 조건이 테스트 목록**이다. 실패하는 테스트를 먼저 쓰고, 통과시키고, 정리한다. (`AGENTS.md` 개발 규율)

- 테스트 이름에 인수 조건 ID를 박는다: `it("F-PS-002 · invalid graph는 runtime에 전달되지 않는다", ...)`.
- 대응 테스트가 없는 인수 조건이 남아 있으면 그 기능은 완료가 아니다.
- 릴리스 게이트(대표 프롬프트 10종, 수정 시나리오 R-01\~R-05)는 [`02-representative-prompts.md`](./02-representative-prompts.md)에 별도로 고정돼 있으며, 자동화 가능한 항목은 전부 자동 테스트다.
- 결정론이 전제다 (D-04). 시간·난수·네트워크 의존은 주입 가능한 형태로 바꾼다.

---

## D-07. 언어

**결정** — 프롬프트 입력은 한국어·영어 모두 받고, UI 카피와 예시 칩은 한국어 우선. 에이전트 시스템 프롬프트는 한국어 장면 묘사를 1급으로 다룬다.

---

## D-08. 범위 상한은 **validator가 강제**한다 (프롬프트 신뢰 금지)

릴리스 제약(9:16 / 5\~15초 / 씬 1 / 샷 ≤3 / 배우 ≤2 / 프리미티브 소품 ≤5 / 동작 5종)은 LLM 지시가 아니라 스키마와 클램프 로직으로 강제한다. 초과 요청은 **의미를 보존하며 축소**하고, 무엇을 줄였는지 사용자에게 문장으로 알린다 (FR-01).

---

## D-09. 패키지 네임스페이스 두 개를 의도적으로 유지한다

`holiday-studio`는 여러 쐐기를 시도하는 실험실이고 Previz Studio는 그중 하나다. 따라서 스코프를 나눈다.

| 스코프 | 뜻 | 현재 |
| --- | --- | --- |
| `@workspace/*` | 저장소 공통 인프라. 어떤 쐐기든 쓴다. | `ui`, `eslint-config`, `typescript-config` |
| `@previz/*` | Previz Studio 제품 코드. 이 쐐기를 버리면 같이 버린다. | `web`, `scene-graph`, `previz-runtime`, `agent`, `storage` |

shadcn 스캐폴드가 만든 `@workspace/*`는 그대로 둔다 (`components.json`·tsconfig alias가 그 이름을 가리키므로 이름만 바꾸는 리팩터는 순수 비용이다). 새 제품 패키지는 전부 `@previz/*`로 만든다.

---

## D-11. 프로젝트 생성 중복 제출 가드는 DB-level idempotency key (G-9a)

**결정** — `ProjectStore.createProject`가 `(ownerSessionId, sourcePrompt)` 쌍에 대해 **바운드된 dedupe window** 안에서 idempotent하도록, Postgres에 별도 클레임 테이블(`project_idempotency_keys`)과 유니크 제약을 추가한다. (`supabase/migrations/20260808020202_add_project_idempotency_key.sql`, `packages/storage/src/project-store.ts`)

이전 가드는 `apps/web/app/actions.ts`의 프로세스 내 `Map`(`inFlightCreations`) 하나였다 — 같은 서버 인스턴스 안의 동시 요청은 막았지만, 인스턴스가 여러 개면(로드 밸런서 뒤) 각 프로세스가 자기 Map만 봐서 두 프로젝트가 생길 수 있었다. REL-PS-001이 "배포 전 처리 필요"로 명시한 갭이 이것이다.

- **키**: `ownerSessionId`와 `sourcePrompt`를 해시한 값 (`packages/storage/src/internal/idempotency-key.ts`). 시간 성분을 키 자체에 넣지 않는다 — 두 호출자의 시계가 우연히 같은 시간 버킷에 들어가야만 dedupe가 성립하는 설계는 경계에서 flaky해지기 쉽다.
- **윈도우**: 클레임이 "살아있다"고 인정하는 기간(현재 10초, `DEFAULT_IDEMPOTENCY_WINDOW_MS`)은 애플리케이션 코드가 클레임 행의 `created_at`을 보고 판단한다. 오래된 클레임은 재사용 전에 삭제한다 — 그래서 같은 프롬프트를 정말로 다시 제출하는 정당한 재시도는 윈도우가 지나면 막히지 않는다.
- **트레이드오프, 숨기지 않고 명시**: 윈도우 안에 들어오는 "진짜 재시도"(사용자가 의도적으로 3초 뒤 같은 프롬프트를 다시 제출)도 첫 제출의 프로젝트로 합쳐진다 — 로그인 없는 익명 v0.1에서는 감내할 만한 오탐으로 판단했다. 반대로 두 호출이 윈도우 경계(예: 9.999초 vs 10.001초)를 사이에 두고 들어오면 dedupe를 놓칠 수 있다 — 이 역시 완벽한 락이 아니라 "실용적으로 충분히 넓은 창"이라는 점을 인정한다.
- **경쟁 처리**: 클레임 테이블의 유니크 제약이 실제 심판이다. 두 호출이 모두 "클레임 없음"을 보고 프로젝트 행을 만들었더라도, 클레임 삽입에서 진 쪽은 자신이 만든 행을 삭제하고 이긴 쪽의 프로젝트를 반환한다 — "정확히 한 행"이 근사치가 아니라 보장이 되도록.
- **호출자 계약 변경**: `createProject`는 이제 `StorageResult<{ status: "created" | "duplicate"; project: Project }>`를 반환한다. `apps/web/app/actions.ts`는 `status: "duplicate"`를 받으면 두 번째 워크플로 run을 시작하지 않고 `runId` 없이 기존 프로젝트로 리다이렉트한다 (`/studio/[projectId]`가 `runId`를 optional로 다룬다).
- 프로세스 내 `Map`은 **완전히 제거하지 않았다** — same-process 경합의 흔한 경우에서 DB 왕복(및 클레임 충돌 시 보정 삭제)을 피하고, 무엇보다 두 번째 호출자가 첫 번째와 **같은 `runId`**를 받을 수 있는 유일한 경로이기 때문이다(DB 레벨 가드는 프로젝트 행만 돌려줄 뿐 이미 떠 있는 workflow run을 모른다). DB의 idempotency key가 실제 정합성 보장이고, Map은 지연시간/UX 최적화로 격하됐다는 점을 `inFlightCreations`의 주석에 명시했다.

---

## 열린 항목 (제품 결정 필요, 엔지니어링 블로커 아님)

- 초대 사용자를 생성 영상 경험자로 제한할지 → 관찰 테스트 모집 기준
- 승인자·승인일 (PRD 승인 기록 미정)
