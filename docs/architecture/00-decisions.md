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
| 저장소 | 드라이버 인터페이스 + 로컬 파일 드라이버 | D-06 |
| Export | WebCodecs (클라이언트) | D-02 |

`cacheComponents`는 v0.1에서 **켜지 않는다**. Studio는 거의 전부 동적이고, 지금 켜면 라우트 정리 비용이 제작 루프 검증보다 앞선다. Share viewer가 트래픽을 받기 시작하면 재검토한다.

---

## D-06. 저장소는 드라이버 뒤에 둔다

**결정** — `packages/storage`에 `ProjectStore` 인터페이스를 정의하고 v0.1은 로컬 드라이버로 시작한다.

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

- v0.1 기본 드라이버: 서버 파일시스템(JSON) — 자격 증명 없이 전 기능이 로컬에서 돌아간다.
- 배포용 Postgres/Supabase 드라이버는 같은 인터페이스로 나중에 추가한다. 앱 코드는 바뀌지 않는다.

**근거** — PRD가 Supabase를 “후보, Spike 전 비확정”으로 둔다. 자격 증명 대기로 제작 루프 구현이 막히면 안 된다.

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

## 열린 항목 (제품 결정 필요, 엔지니어링 블로커 아님)

- 초대 사용자를 생성 영상 경험자로 제한할지 → 관찰 테스트 모집 기준
- 승인자·승인일 (PRD 승인 기록 미정)
