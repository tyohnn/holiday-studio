# 감사: F-PS-009/010/011 + 릴리스 체크리스트 (Previz Studio v0.1 Closed Alpha)

**감사일:** 2026-08-07
**대상 커밋:** `c795e2e` (`claude/previz-studio-alpha-224f46`)
**성격:** 읽기 전용 감사. 코드/문서를 고치지 않았고, git 명령도 실행하지 않았고, Notion에 쓰지 않았다.
**원본:** Notion `Features` 데이터소스(`collection://a63346da-c456-835a-992e-872dc97494ee`), `REL-PS-001`, `PRD-PS-001`를 직접 fetch했다(로컬 `docs/specs/` 미러가 아님).

## 검증 환경의 한계 (모든 검증불가 판정의 공통 근거)

- `ANTHROPIC_API_KEY`가 이 세션에 설정돼 있지 않다 (`env | grep -i anthropic` → 값 없음). 모델을 실제로 호출하는 검증(대표 프롬프트 10개, revision 성공률 등)은 이 환경에서 실행할 수 없다.
- 이 감사 환경의 인앱 브라우저는 문서를 `hidden` 상태로 유지해 WebGL 캔버스가 실제로 그려지지 않는다. 3D previz가 "재생됐다"는 것을 스크린샷/브라우저 자동화로 증명할 수 없다.
- 저장소에 Playwright/Chrome·Safari 매트릭스 설정이 없다 (`find . -iname "playwright*"` → 0건). 브라우저 간 재생 검증은 이 환경에서 불가능하다.

이 세 조건이 걸리는 항목은 아래에서 **검증불가**로 표기하고, 무엇을 어디서 돌려야 하는지 명시했다.

---

## 1. 기능 인수 조건

### F-PS-009 · Unlisted Share (Notion, 검토 중)

| 인수 조건 | 판정 | 근거 |
| --- | --- | --- |
| 방문자가 로그인 없이 재생한다 | **부분** | 저장 계층은 충족: `resolveShare`는 `ownerSessionId`를 받지 않는 설계(`packages/storage/src/project-store.ts:345-403`, `types.ts:89-96` 주석)이고 `packages/storage/tests/shares.test.ts:94-110` `"F-PS-009 · 방문자가 로그인 없이 재생한다 — resolves the pinned version + a public project projection while live"`가 통과 대상 로직을 검증한다. 하지만 제품 표면이 이걸 호출하지 않는다: `apps/web/app/s/[token]/page.tsx:12-17`이 "There is no share resolver wired up yet... every token currently resolves to this state"라고 스스로 명시하며, 토큰 값과 무관하게 항상 무효 링크 에러 화면만 렌더한다. `resolveShare`를 호출하는 코드는 `apps/web` 전체에서 0건(grep 확인). 실사용자는 이 인수 조건을 절대 만족시킬 수 없다. |
| 방문자는 편집·원본 graph 접근이 불가능하다 | **부분** | `packages/storage/tests/shares.test.ts:112-128`가 `PublicProject`에 `ownerSessionId`/`sourcePrompt`/`status`가 없음을 어서션(`Object.keys(publicProject).sort()` === `["id","title"]`)으로 확인한다. 저장 계층 충족이지만, 위와 같은 이유로 뷰어 라우트 자체가 없어 제품으로서는 검증 대상이 존재하지 않는다. |
| 비활성화 직후 링크 접근이 차단된다 | **부분** | `packages/storage/tests/shares.test.ts:137-155` `"F-PS-009 · 비활성화 직후 링크 접근이 차단된다 — resolves to null immediately after revoke"`가 revoke 직후 `resolveShare`가 `null`을 반환함을 검증한다. `revokeShare` 호출부도 `apps/web`에 0건 — owner가 공유를 끌 UI 자체가 없다. |

**요약:** 저장소 계층(`createShare`/`revokeShare`/`resolveShare`, `packages/storage/src/project-store.ts:251-403`)은 35개 통합 테스트 중 11개가 shares 전용으로 견고하게 커버한다(`packages/storage/tests/shares.test.ts`, `it("..."` 11건). 그러나 **share를 만드는 UI도, `/s/[token]`에서 그걸 여는 로직도 apps/web에 존재하지 않는다** — F-PS-009는 백엔드 완성 + 제품 미배선 상태다.

### F-PS-010 · Project Library (Notion, 검토 중)

| 인수 조건 | 판정 | 근거 |
| --- | --- | --- |
| 최근 수정 순으로 목록이 표시된다 | **부분** | 저장 계층 충족: `packages/storage/src/project-store.ts:111-130`가 `.order("updated_at", { ascending: false })`로 정렬하고, `packages/storage/tests/projects.test.ts:89-112` `"F-PS-010 · 최근 수정 순으로 목록이 표시된다 — most-recently-updated first"`가 트리거로 `updated_at`을 갱신한 뒤 순서를 검증한다. 그러나 `apps/web/app/works/page.tsx`(My Works 라우트)는 `listProjects`를 전혀 호출하지 않는다 — 코드 주석이 명시: `"There is no storage driver wired up yet (D-06), so every visit is necessarily the empty state"` (1-9행). `apps/web` 전체에서 `listProjects` 호출 0건(grep 확인). |
| 최신 성공 version을 다시 재생한다 | **부분** | 동일 능력이 Studio 경로에는 있다: `apps/web/lib/studio/scene-source.ts:58-91`의 `loadSceneSource`가 `listVersions`의 마지막(최고 seq) 항목을 "최신"으로 로드하고, `apps/web/tests/scene-source.test.ts:89-103`가 이를 검증한다(단, 테스트 태그는 `F-PS-007`이지 `F-PS-010`이 아니고, Studio 재진입 경로이지 Project Library 카드 클릭 경로가 아니다). Project Library 자체 라우트(`/works`)는 프로젝트 목록도, "열기" 동작도 없다. |
| 빈 상태와 오류 상태가 있다 | **부분** | `empty` 상태 UI는 존재한다(`apps/web/app/works/page.tsx:20-44`, "아직 작품이 없어요"). 그러나 이건 실제 상태 판별 로직이 없는 **하드코딩된 유일한 상태**다 — `loading`/`ready`/`failed` 상태에 대응하는 분기나 UI가 코드에 없다(파일 전체 47줄, 조건 분기 0건). 인수 조건이 요구하는 "빈 상태와 오류 상태" 중 오류 상태는 없다. |
| 타 사용자 프로젝트에 접근할 수 없다 | **부분** | 저장 계층 충족: `packages/storage/tests/projects.test.ts:67-75, 114-132`가 `getProject`/`listProjects` 모두 세션 격리를 검증한다(`"F-PS-010 · 타 사용자 프로젝트에 접근할 수 없다"` 2건). 다만 위와 같이 이 경로를 쓰는 제품 UI가 없어 "제품에서" 검증된 적은 없다. |

**요약:** `ProjectStore`의 소유권 격리·정렬은 견고히 테스트됐다(`packages/storage/tests/projects.test.ts` 6건). **My Works 화면은 여전히 빈 상태 하드코딩 하나뿐이며 스토리지를 전혀 호출하지 않는다** — 코드 자체 주석이 이를 인정한다.

### F-PS-011 · Core Product Analytics (Notion, 검토 중)

| 인수 조건 | 판정 | 근거 |
| --- | --- | --- |
| 핵심 funnel을 cohort로 계산할 수 있다 | **미충족** | analytics 이벤트가 어디에서도 방출되지 않는다(§3 참조). 계산할 원본 데이터 자체가 없다. |
| 생성·수정 실패 단계를 reason code로 분류한다 | **부분** | reason code *개념*은 `packages/agent`/`packages/scene-graph`에 존재한다(`packages/agent/tests/reason-codes.test.ts`, `dbError`/`StorageError.kind` 등 `packages/storage/src/errors.ts`). 하지만 이것들은 함수 반환값이지 **측정 이벤트로 전송되는 reason code**가 아니다 — 이벤트 파이프라인이 없으므로 "분류해서 본다"가 불가능하다. |
| 중복 이벤트를 식별할 수 있다 | **미충족** | 이벤트 파이프라인, id 정책(anonymous/user/project/session), dedup 로직 모두 코드에 없다. |
| 개발·테스트 이벤트를 운영 지표에서 분리한다 | **미충족** | 같은 이유로 분리할 지표 자체가 없다. |

**요약:** **F-PS-011은 코드베이스에 전혀 존재하지 않는다.** analytics SDK(PostHog/Amplitude/Segment/Mixpanel/Plausible/GA 등) 의존성이 모노레포 어느 `package.json`에도 없고, 14개 이벤트 이름(PRD 11개 + F-PS-011 확장 2개 + F-PS-009 `share_revoked`) 중 단 하나도 소스 문자열로 등장하지 않는다(전수 grep, 0건). 4개 인수 조건 모두 그 전제인 "이벤트가 방출된다"부터 성립하지 않는다.

---

## 2. 릴리스/PRD 체크리스트

출처: `REL-PS-001`(🚀 Previz Studio v0.1 — Closed Alpha)의 **출시 조건**·**Go 기준**, `PRD-PS-001`(🎯 Previz Studio MVP v0.1)의 **출시 판정**.

| 항목 | 출처 | 판정 | 근거 | 어디서 검증해야 하는가 |
| --- | --- | --- | --- | --- |
| 대표 프롬프트 10개 중 8개 이상이 수동 코드 수정 없이 재생된다 | REL 출시조건 / PRD 출시판정 | **검증불가** | `packages/agent/tests-model/representative-prompts.test.ts`가 정확히 이 10개 프롬프트를 하네스로 갖고 있고, `ANTHROPIC_API_KEY`가 없으면 자체적으로 skip한다(1-37행 주석 및 `HAS_API_KEY` 가드). 이 하네스조차 "판정 조건 2(런타임 끝까지 재생)와 5(연출 의도 — 사람 판정)는 자동화하지 않는다"고 명시(11-25행) — API 키가 있어도 이 테스트만으로는 게이트를 완전히 검증 못 한다. | `ANTHROPIC_API_KEY`가 있는 환경에서 `pnpm test:model`(packages/agent) 실행 + 런타임 재생 확인(수동 또는 별도 하네스) + 10개에 대한 단일 판정자의 "연출 의도 반영" 사람 판정. |
| 첫 preview P50 90초 이하, P95 180초 이하이다 | REL 출시조건 | **미충족** | 측정할 이벤트(`first_preview_ready` 등)가 방출되지 않으므로(§3) 지표를 낼 방법이 없다. 실측 없이는 게이트 판정 자체가 불가능. | 프로덕션/스테이징에서 실제 이벤트가 쌓인 뒤 analytics 대시보드에서 계산. 그 전에 F-PS-011부터 구현돼야 한다. |
| revision 성공률 80% 이상이다 | REL 출시조건 | **검증불가** | `revision_succeeded`/`revision_failed` 이벤트가 없어 실측 불가(§3). 코드 레벨 단위 테스트(`packages/agent/tests/revise-scene.test.ts`, `packages/scene-graph/tests/patch.test.ts`)는 개별 patch 로직의 정확성만 mock 모델로 검증하며, 모집단 성공률과는 다른 질문이다. | 실 트래픽 또는 대표 프롬프트 데이터셋에 대해 실제 모델로 반복 실행한 성공률 집계. `ANTHROPIC_API_KEY` 필요 + F-PS-011의 이벤트 파이프라인 필요. |
| camera, blocking, timing 수정 시나리오가 각각 통과한다 | REL 출시조건 / PRD 출시판정 | **부분** | 세 카테고리 모두 구조적(스키마·patch 적용) 단위 테스트는 있다: camera(`packages/scene-graph/tests/patch.test.ts:12-33,136-152`, `packages/agent/tests/revise-scene.test.ts:55-71`), blocking(`move_actor` op — `packages/scene-graph/src/patch.ts:69,206`, `packages/agent/tests/patch-schema.test.ts`), timing(`packages/scene-graph/tests/materialize.test.ts:199-240`, `patch.test.ts:233-`). 그러나 이건 모두 **mock 모델/순수 함수** 레벨이고, 실제 자연어 입력 → 실제 모델 → patch까지 이어지는 회귀 시나리오는 `packages/agent/tests-model`에만 있으며 API 키가 없어 이 환경에서는 실행되지 않는다. | `ANTHROPIC_API_KEY` 보유 환경에서 `pnpm test:model` 및 camera/blocking/timing 각각에 대한 실제 자연어 revision 프롬프트 회귀 실행. |
| MP4와 unlisted link가 Chrome·Safari에서 재생된다 | REL 출시조건 | **검증불가** | Playwright 등 브라우저 매트릭스 설정이 저장소에 없다(`find . -iname "playwright*"` 0건). 게다가 unlisted link 쪽은 F-PS-009가 §1에서 본 대로 제품에 배선돼 있지 않아 "재생"할 뷰어 자체가 없다. MP4 export 쪽은 `packages/previz-runtime`에 encoder(`src/export.ts`, `src/capture/`)와 자체 단위 테스트가 있으나, 그 산출물을 실제 Chrome/Safari에서 재생 검증하는 자동화는 없다. | Chrome·Safari 실기기/헤드리스 매트릭스(Playwright cross-browser) 구축 후 (a) export된 MP4 재생 확인, (b) F-PS-009 뷰어 라우트가 실제로 구현된 뒤 unlisted link 재생 확인. |
| 중대 오류가 없고 실패 후 복구·재시도가 가능하다 | REL 출시조건 | **부분** | 저장 계층은 실패 격리를 테스트한다: revision 실패 시 기존 버전 유지(`packages/scene-graph/tests/patch.test.ts:101-`, `packages/agent/tests/revise-scene.test.ts:72-86`), restore가 비파괴적임(`packages/storage`의 `restoreVersion`은 새 버전만 추가). export/share 경로는 §1처럼 제품에 배선 자체가 안 됐으므로 그 실패·재시도 경로는 존재하지 않는 기능에 대한 질문이라 판정 불가에 가깝다. "중대 오류 없음"은 프로덕션 관측 없이는 판정 불가. | 실 배포 후 에러 모니터링(Sentry 등 — 코드베이스에 미발견) + F-PS-009 배선 완료 후 그 실패 경로 테스트. |
| 생성, 첫 재생, 수정, export, share 이벤트가 측정된다 | REL 출시조건 | **미충족** | §3과 동일 — 이벤트 파이프라인 자체가 없다. | F-PS-011 구현 자체가 검증 대상. |
| 생성 사용자 60% 이상이 도움 없이 첫 previz를 재생 (Go 기준) | REL Go기준 | **검증불가** | 측정 인프라 부재(§3)로 계산 불가. 이 항목은 원래도 "출시 후 초대 사용자 관찰"로 판정하는 지표라 사전 코드 감사로 충족 여부를 낼 수 없는 항목이지만, 최소 조건인 이벤트 파이프라인조차 없다. | 초대 사용자 코호트에 대해 F-PS-011 이벤트 기반 관찰. |
| 생성 사용자 50% 이상이 수정 2회 수행 (Go 기준) | REL Go기준 | **검증불가** | 상동. | 상동. |
| 생성 사용자 40% 이상이 export 또는 share 실행 (Go 기준) | REL Go기준 | **검증불가** | 상동, 게다가 export/share UI 자체가 없어 사용자가 애초에 실행할 수 없다(§1). | 상동 + export/share UI 배선. |
| 3샷·2배우·15초 상한 강제 (PRD 출시판정) | PRD 출시판정 | **부분** | `packages/scene-graph`의 validator/clamp 로직이 상한을 강제하는 단위 테스트는 풍부하다(`packages/scene-graph/tests/patch.test.ts:206-` add_shot 3샷 클램프 등). 다만 이건 코드 유닛 레벨 검증이며, 대표 프롬프트를 통한 end-to-end 강제 확인은 위와 같이 API 키 필요. | 이미 코드 레벨은 충족에 가까움 — 남은 건 모델 경유 e2e 확인(`test:model`). |
| 직전 버전 복원 가능 (PRD 출시판정) | PRD 출시판정 | **충족** | `packages/storage/src/project-store.ts:220-249`(`restoreVersion`)와 `apps/web/app/studio/[projectId]/actions.ts`(`restoreVersionAction`, 1-43행)가 실제 제품 경로로 배선돼 있다. F-PS-007 관련 스토리지 테스트(`packages/storage/tests/versions.test.ts`, 12건)가 비파괴적 복원을 검증한다. 이 항목은 이번 감사에서 §1 세 기능 밖이라 테스트 목록을 전수 확인하진 않았으나, 코드 배선과 테스트 존재는 명확히 확인됨. | (참고용 — 스코프 밖) 필요시 `packages/storage/tests/versions.test.ts` 전체 재확인. |
| MP4와 unlisted share 작동 (PRD 출시판정) | PRD 출시판정 | **부분/미충족** | MP4 encoder(`packages/previz-runtime`)는 패키지 레벨로 존재하고 자체 테스트가 있지만 `apps/web`에서 이를 호출하는 export 버튼/액션이 없다(grep 0건 — studio-shell에 export 관련 실제 트리거 없음). unlisted share는 §1처럼 완전 미배선. 즉 "작동"의 정의(사용자가 눌러서 됨)로 보면 둘 다 미충족, "구현 존재"로 보면 부분. | UI 배선 여부를 실제로 클릭 테스트(Chrome/Safari e2e)로 확인 — 현재는 시도할 버튼조차 없다. |
| 초대 사용자 5명 관찰 테스트 완료 (PRD 출시판정) | PRD 출시판정 | **미충족** | 릴리스 페이지 "출시 결과" 섹션이 "실제 출시일: 미정 / 출시 후 기록"으로 비어 있음 — 아직 수행 전. | 알파 오픈 후 수행. |

### 드리프트 체크 (Notion 원본 vs `docs/specs/`)

- `docs/specs/features.md`의 F-PS-009/010/011 섹션(401-538행)은 이번에 fetch한 Notion 원본과 문구·인수 조건·이벤트 목록까지 **사실상 동일**하다(둘 다 2026-08-06 04:19 갱신 기준). 유의미한 드리프트 없음.
- `REL-PS-001`(출시 조건/Go 기준)과 `PRD-PS-001`(출시 판정/측정 이벤트)에 대응하는 로컬 미러 문서는 `docs/` 어디에도 없다(`docs/specs`, `docs/architecture` 전수 grep 0건). 드리프트를 논할 대상 자체가 없다 — 이 체크리스트들의 유일한 소스는 Notion이라는 뜻이고, 로컬에서 이 게이트를 추적하는 문서가 없다는 점 자체가 프로세스 갭이다.
- 이벤트 목록 불일치(원본 내부): `PRD-PS-001`의 "측정 이벤트" 섹션은 11개(`compose_submitted, first_preview_ready, preview_played, revision_requested/succeeded/failed, version_restored, export_started/succeeded, share_created/viewed`)인 반면, 같은 PRD가 가리키는 `F-PS-011`의 "이벤트" 섹션은 13개(위 11개 + `scene_generation_started`, `export_failed`)다. `F-PS-009`는 별도로 `share_revoked`까지 얹어 총 14개 고유 이벤트 이름이 세 문서에 흩어져 있다. 어느 쪽이 게이트의 SSOT인지 Notion 안에서도 불일치한다.

---

## 3. 측정 이벤트 (PRD-PS-001 "측정 이벤트" 11개 기준)

| 이벤트 | 방출되는가 | 근거 |
| --- | --- | --- |
| `compose_submitted` | 아니오 | 전체 저장소 grep(`*.ts`, `*.tsx`, `*.sql`) 0건. `apps/web/app/actions.ts`(Compose 제출 서버 액션)에도 이벤트 전송 코드 없음. |
| `first_preview_ready` | 아니오 | 0건. `packages/previz-runtime` ready 상태 전환 지점에도 이벤트 훅 없음. |
| `preview_played` | 아니오 | 0건. |
| `revision_requested` | 아니오 | 0건. `apps/web/app/api/studio/[projectId]/revise/route.ts`에도 없음. |
| `revision_succeeded` | 아니오 | 0건. |
| `revision_failed` | 아니오 | 0건. |
| `version_restored` | 아니오 | 0건. `restoreVersionAction`(`apps/web/app/studio/[projectId]/actions.ts`)에도 이벤트 전송 없음. |
| `export_started` | 아니오 | 0건. 애초에 export를 트리거하는 UI/route 자체가 없음(§2). |
| `export_succeeded` | 아니오 | 0건. |
| `share_created` | 아니오 | 0건. `createShare` 호출부(`apps/web`) 자체가 없음(§1). |
| `share_viewed` | 아니오 | 0건. `/s/[token]`가 `resolveShare`를 호출하지 않으므로 "조회"라는 사건 자체가 발생하지 않음. |

**11개 전부 미방출.** 참고로 확장 이벤트(`scene_generation_started`, `export_failed`, `share_revoked`)도 동일하게 0건 — analytics는 이름 하나 수준에서도 코드베이스에 존재하지 않는다. 의존성 목록(모든 `package.json`)에도 PostHog/Amplitude/Segment/Mixpanel/Plausible/GA/`@vercel/analytics` 등 analytics SDK가 하나도 없다.

---

## 갭 (출시 위협도 순)

1. **Core Product Analytics(F-PS-011)가 통째로 없다.** 이벤트 파이프라인, SDK, id 정책 모두 0. `REL-PS-001` 출시 조건의 "생성, 첫 재생, 수정, export, share 이벤트가 측정된다"부터 성립하지 않고, P50/P95 시간, revision 성공률, Go 기준 3개(60%/50%/40%) 전부 이것에 의존한다. **이게 없으면 이번 알파의 go/no-go 자체를 판단할 방법이 없다.** 우선순위 1위.

2. **Unlisted Share(F-PS-009)가 저장 계층만 있고 제품에 배선돼 있지 않다.** `/s/[token]`은 토큰 값과 무관하게 항상 "링크 무효" 에러만 보여주는 하드코딩 페이지다(`apps/web/app/s/[token]/page.tsx`). `createShare`/`resolveShare`/`revokeShare`를 호출하는 코드가 `apps/web`에 0건. Studio에 share 생성 버튼도 없다. PRD 출시 판정의 "MP4와 unlisted share 작동"이 share 쪽에서 명백히 미충족이며, 릴리스 목표 문장("결과를... 비공개 링크로 공유한다")의 절반이 존재하지 않는다.

3. **Project Library(F-PS-010, My Works)도 스토리지에 연결돼 있지 않다.** `listProjects` 호출이 `apps/web` 전체에서 0건이고, `/works`는 실제 데이터 유무와 무관하게 항상 빈 상태만 렌더한다. 오류 상태 UI도 없다. 사용자가 프로젝트를 저장하고 "돌아와서" 다시 여는 루프(AGENTS.md가 말하는 "의도 → 결과 → 수정" 루프의 재방문 구간)가 제품에 없다.

4. **Export(MP4)도 UI 트리거가 없다.** `packages/previz-runtime`의 encoder는 패키지 레벨로 잘 만들어져 있고 테스트도 있지만, Studio 화면에 export 버튼/액션이 없어(grep 확인) 사용자가 도달할 방법이 없다. F-PS-009/010과 합쳐서 보면, **"만들기"(Compose→Studio→Revise) 루프는 실제로 배선돼 있지만 "내보내기"(Export/Share/My Works로 돌아오기) 루프 세 개가 전부 스토리지 또는 UI 어느 한쪽에서 끊겨 있다.** PRD 핵심 사용자 흐름의 8단계 중 마지막 두 단계(비교/복원 제외)가 사실상 미완성.

5. **대표 프롬프트/revision 성공률/브라우저 매트릭스 게이트는 이 환경에서 검증불가고, CI에서도 상시 검증되지 않는다.** `test:model`은 `ANTHROPIC_API_KEY`가 없으면 스스로 skip하도록 설계돼 있어(의도적 설계는 합리적이지만) 이 게이트가 "그린을 봤다"로 통과 보고된 적이 있는지조차 이 저장소 상태만으로는 알 수 없다. Playwright 등 Chrome/Safari 매트릭스는 아예 없다. 알파를 열기 전 이 두 가지를 (a) API 키가 있는 환경에서 최소 1회 실행한 로그, (b) 브라우저 매트릭스 자동화 또는 최소 수동 체크리스트로 별도 확보해야 한다.

6. **REL-PS-001/PRD-PS-001의 출시 게이트를 추적하는 로컬 문서가 없다.** `docs/`에 미러가 없어 이 체크리스트들이 코드 변경과 함께 리뷰되는 구조가 아니다. Notion 원본 내부에서도 측정 이벤트 목록이 문서마다 11/13/14개로 흔들린다 — SSOT가 하나로 정리돼 있지 않다. 위 5개 갭에 비하면 급하진 않지만, 그대로 두면 "출시 조건 충족"이라는 주장이 다음에도 이번처럼 코드를 직접 열어보기 전까진 검증 불가능한 상태로 반복된다.
