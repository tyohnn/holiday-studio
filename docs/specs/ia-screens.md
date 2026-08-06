# Previz Studio v0.1 — IA · 화면 명세 (Notion mirror)

> 이 문서는 Notion의 IA / Pages(화면) 데이터소스를 그대로 미러링한 것이다 (동기화 시각: 2026-08-06). 원본이 SSOT이며, 이 파일은 로컬 참조용 스냅샷이다.

## IA

루트 IA 노드: **Previz Studio** (`IA-PS-000`) — Compose → Studio → Export/Share가 핵심 경로.

### 라우트 / 노드 트리

```
Previz Studio (IA-PS-000, 사이드바 그룹)  — /
├─ Home / Compose (IA-PS-010, 화면)       — /
├─ Studio (IA-PS-020, 화면)               — /studio/[id]
│  ├─ Preview Canvas (탭)                 — 정렬 순서 21
│  ├─ Agent Chat (탭)                     — 정렬 순서 22
│  └─ Shot Timeline (탭)                  — 정렬 순서 23
├─ My Works (IA-PS-030, 화면)             — /works
└─ Share Viewer (IA-PS-040, 화면)         — /s/[token]
```

v0.1 범위: Compose, Studio, My Works, Share, Export/Share/Version 모달.
v0.2 이후 후보 (이번 릴리즈 비포함): Look-up, Feed, Remix.

### IA-PS-000 — Previz Studio

- URL: https://app.notion.com/p/3b4346dac4568109856ce0e29eeb3b55
- 노드 유형: 사이드바 그룹 · 상태: 진행 중 · 제품: Previz Studio · 접근 가능 역할: 창작자

> **노드 요약:** Previz Studio 웹앱의 최상위 IA. v0.1은 대시보드가 아니라 Compose → Studio → Export/Share 루프를 중심으로 한다.

**목적**
- 창작자가 텍스트로 previz를 만들고, Studio에서 수정·재생한 뒤 MP4 또는 unlisted 링크로 전달한다.

**위치 및 진입 경로**
- 상위 노드: 없음 (제품 루트)
- 진입 경로: `/` 또는 초대 링크 → Compose / Studio

**하위 구조**

| 하위 노드 | 유형 | 설명 | 정렬 순서 |
|---|---|---|---|
| Home / Compose | 화면 | 장면 설명 입력과 첫 생성 | 10 |
| Studio | 화면 | preview + 에이전트 채팅 + 타임라인 | 20 |
| My Works | 화면 | 내 프로젝트 목록 | 30 |
| Share Viewer | 화면 | unlisted 읽기 전용 재생 | 40 |

**접근 권한**
- Closed Alpha: 초대된 창작자

**포함 콘텐츠 및 기능**
- v0.1: Compose, Studio, My Works, Share, Export/Share/Version 모달
- v0.2 이후 후보: Look-up, Feed, Remix (이번 릴리즈 비포함)

**관련 PRD·화면**
- PRD: https://app.notion.com/p/3b4346dac4568103b578dc872027fb53

**미결정 사항**
- [ ] 첫 preview 전 로그인 강제 여부
- [ ] 글로벌 네비가 필요한지, Compose/Studio 중심 풀스크린인지

---

### IA-PS-010 — Home / Compose

- URL: https://app.notion.com/p/3b4346dac45681a2a8c3ea30d0bd9130
- 노드 유형: 화면 · 상위 IA 노드: Previz Studio · 상태: 진행 중 · 정렬 순서: 10

> **노드 요약:** 장면 설명을 입력하고 첫 previz 생성을 시작하는 진입 화면.

**목적**
- 대시보드 없이 한 줄/한 문단 입력으로 바로 생성 루프에 들어간다.

**위치 및 진입 경로**
- 상위 노드: Previz Studio
- 진입 경로: `/` · "새 장면" CTA

**하위 구조**
- 없음 (단일 화면). 제출 후 Studio로 이동.

**접근 권한**
- 창작자 (로그인 강제 여부는 미결정)

**포함 콘텐츠 및 기능**
- Prompt Composer, 예시 칩, 길이/분위기 힌트, 생성 제출

**관련 PRD·화면**
- PRD: https://app.notion.com/p/3b4346dac4568103b578dc872027fb53

**미결정 사항**
- [ ] 비로그인 생성 허용 여부

---

### IA-PS-020 — Studio

- URL: https://app.notion.com/p/3b4346dac4568134bbd4ee1ab9795b49
- 노드 유형: 화면 · 상위 IA 노드: Previz Studio · 상태: 진행 중 · 정렬 순서: 20

> **노드 요약:** previz 재생·자연어 수정·샷 타임라인이 한 화면에 모인 제작 작업실.

**목적**
- "말하면 고쳐지고 바로 다시 재생" 루프의 주 작업면.

**위치 및 진입 경로**
- 상위 노드: Previz Studio
- 진입 경로: Compose 제출 후 · My Works에서 프로젝트 열기 · `/studio/[id]`

**하위 구조**

| 하위 노드 | 유형 | 설명 | 정렬 순서 |
|---|---|---|---|
| Preview Canvas | 탭 | 3D/영상 재생 | 21 |
| Agent Chat | 탭 | 생성·수정 대화 (WorkflowAgent 스트림) | 22 |
| Shot Timeline | 탭 | 샷 순서·길이 scrub | 23 |

**접근 권한**
- 프로젝트 소유 창작자

**포함 콘텐츠 및 기능**
- playback, NL revision, version restore, export/share 액션

**관련 PRD·화면**
- ADR: https://app.notion.com/p/3b4346dac45681c1aa20d4822e578668

**미결정 사항**
- [ ] 모바일에서 Studio를 읽기 전용으로 둘지

---

### IA-PS-030 — My Works

- URL: https://app.notion.com/p/3b4346dac45681758b7fedc160cb5181
- 노드 유형: 화면 · 상위 IA 노드: Previz Studio · 상태: 진행 중 · 정렬 순서: 30

> **노드 요약:** 내 프로젝트 목록과 이어하기 진입점.

**목적**
- 이전 작업을 다시 열고, 새 Compose로 분기한다.

**위치 및 진입 경로**
- 상위 노드: Previz Studio
- 진입 경로: `/works` · 글로벌 네비(있다면)

**하위 구조**
- 없음

**접근 권한**
- 로그인한 창작자 (본인 프로젝트만)

**포함 콘텐츠 및 기능**
- 프로젝트 카드, 최근 버전, Studio 열기, 새 장면

**미결정 사항**
- [ ] 삭제·복제 UX 깊이

---

### IA-PS-040 — Share Viewer

- URL: https://app.notion.com/p/3b4346dac45681469433e04ea9d6881a
- 노드 유형: 화면 · 상위 IA 노드: Previz Studio · 상태: 진행 중 · 정렬 순서: 40

> **노드 요약:** unlisted 토큰으로 열리는 읽기 전용 재생 페이지.

**목적**
- 설치 없이 링크로 피드백을 받는다. remix/feed는 v0.1 제외.

**위치 및 진입 경로**
- 상위 노드: Previz Studio
- 진입 경로: `/s/[token]` (네비에 노출하지 않음)

**하위 구조**
- 없음

**접근 권한**
- 링크 보유자 (로그인 불필요 가능)

**포함 콘텐츠 및 기능**
- 플레이어, 원작 메타(최소), 링크 비활성은 소유자 Studio에서

**미결정 사항**
- [ ] 비로그인 시청 허용 범위

## 화면

| 화면명 | 라우트 | 상태 | Notion URL |
|---|---|---|---|
| Home / Compose | `/` | 진행 중 | https://app.notion.com/p/3b4346dac456814c8262e3ce471848e9 |
| Studio | `/studio/[projectId]` | 진행 중 | https://app.notion.com/p/3b4346dac45681f5afd7f2f35876078a |
| My Works | `/works` | 진행 중 | https://app.notion.com/p/3b4346dac45681d58b54ca66f0ac6682 |
| Share Viewer | `/s/[token]` | 진행 중 | https://app.notion.com/p/3b4346dac456813491a3f9aee73804be |

---

### PG-PS-001 — Home / Compose

- URL: https://app.notion.com/p/3b4346dac456814c8262e3ce471848e9
- 화면 ID: PG-PS-001 · 우선순위: P0 · 화면 상태: 진행 중 · 제품: Previz Studio
- 소속 IA 노드: Home / Compose (IA-PS-010)
- 관련 PRD: https://app.notion.com/p/3b4346dac4568103b578dc872027fb53
- 관련 기능 명세: https://app.notion.com/p/3b4346dac456816bbfa1c45304c27f83 , https://app.notion.com/p/3b4346dac45681f28be2c9ed37377280

> **화면 요약:** 숏드라마 창작자가 장면 설명을 입력하면 에이전트가 첫 previz 생성을 시작한다.

**목적**
- 첫 방문에서 대시보드 없이 "한 문단 → 생성"으로 진입한다.

**진입 경로**
- 사전 조건: Closed Alpha 초대 (로그인 강제 여부는 미결정)
- 진입 위치: `/` · My Works의 "새 장면"

**화면 구성**

| 영역 | 요소 | 설명 |
|---|---|---|
| Hero input | 장면 설명 textarea | 장소·인물·행동·분위기·길이 힌트 |
| Examples | 예시 칩 | 대표 프롬프트 클릭으로 채움 |
| Constraints | 범위 안내 | 9:16 · 5~15초 · 샷≤3 · 배우≤2 |
| CTA | 생성하기 | 제출 → Studio로 이동 + WorkflowAgent 시작 |

**주요 인터랙션**
1. 사용자가 장면을 입력하고 제출한다.
2. 프로젝트를 만들고 Studio로 라우팅한다.
3. Agent Chat에 생성 스트림이 이어진다.

**상태 정의**

| 상태 | 표시 내용 | 가능한 액션 |
|---|---|---|
| 기본 | 빈 입력 + 예시 | 입력, 제출 |
| 로딩 | 프로젝트 생성 중 | 취소(가능하면) |
| 빈 상태 | 해당 없음 | — |
| 오류 | 생성 시작 실패 | 다시 시도 |

**권한**
- 창작자: 생성

**관련 요구사항**
- PRD FR-01 · ADR-PS-001 (WorkflowAgent)

**미결정 사항**
- [ ] 비로그인 첫 생성 허용?
- [ ] 길이 슬라이더를 UI에 둘지, 텍스트만으로 둘지

---

### PG-PS-002 — Studio

- URL: https://app.notion.com/p/3b4346dac45681f5afd7f2f35876078a
- 화면 ID: PG-PS-002 · 우선순위: P0 · 화면 상태: 진행 중 · 제품: Previz Studio
- 소속 IA 노드: Studio (IA-PS-020)
- 관련 PRD: https://app.notion.com/p/3b4346dac4568103b578dc872027fb53
- 관련 기능 명세: https://app.notion.com/p/3b4346dac456816ba111f47b785c993d , https://app.notion.com/p/3b4346dac4568186b1cfcdd61225fbdc , https://app.notion.com/p/3b4346dac456817d9dfbe11a50d9f3c1 , https://app.notion.com/p/3b4346dac45681829b7cce6550d2d818 , https://app.notion.com/p/3b4346dac456813299f9ed39b60faecb , https://app.notion.com/p/3b4346dac4568156a12cf88207d424ef

> **화면 요약:** 창작자가 previz를 재생하고, 자연어로 연출을 고치고, export/share까지 한 곳에서 끝낸다.

**목적**
- "말하면 장면이 움직이고, 다시 말하면 고쳐진다" 루프의 주 작업면.

**진입 경로**
- 사전 조건: 프로젝트 소유
- 진입 위치: Compose 제출 후 · My Works · `/studio/[projectId]`

**화면 구성**

| 영역 | 요소 | 설명 |
|---|---|---|
| Preview | 3D/영상 캔버스 | play / pause / restart / scrub |
| Chat | Agent Chat | WorkflowAgent 스트림 · 수정 입력 |
| Timeline | Shot Timeline | 최대 3샷 · 길이 표시 |
| Actions | Export / Share / History | 모달로 분기 |

**주요 인터랙션**
1. 생성 스트림이 끝나면 자동 또는 원탭 재생.
2. "카메라 더 가까이" 등 수정 → patch → 재재생.
3. Export 또는 Share로 결과를 전달.
4. History에서 직전 버전 복원.

**상태 정의**

| 상태 | 표시 내용 | 가능한 액션 |
|---|---|---|
| 기본 | 최신 버전 ready | 재생, 수정, export, share |
| 로딩 | 에이전트 생성/수정 중 | 진행 보기, (가능하면) 중단 |
| 빈 상태 | 생성 실패 후 씬 없음 | 다시 생성, Compose로 |
| 오류 | revision/export 실패 | 재시도, 복원 |

**권한**
- 소유 창작자만 편집

**관련 요구사항**
- FR-02~05 · ADR-PS-001

**미결정 사항**
- [ ] 데스크톱 3분할 vs 모바일 탭 스택
- [ ] Preview가 실시간 3D인지 렌더 클립인지 (스파이크)

---

### PG-PS-003 — My Works

- URL: https://app.notion.com/p/3b4346dac45681d58b54ca66f0ac6682
- 화면 ID: PG-PS-003 · 우선순위: P1 · 화면 상태: 진행 중 · 제품: Previz Studio
- 소속 IA 노드: My Works (IA-PS-030)
- 관련 PRD: https://app.notion.com/p/3b4346dac4568103b578dc872027fb53
- 관련 기능 명세: https://app.notion.com/p/3b4346dac45681ef8fdee33778ab3d77 , https://app.notion.com/p/3b4346dac45681f18db8d2b264226b99

> **화면 요약:** 창작자가 자신의 previz 프로젝트를 찾고 다시 Studio로 연다.

**목적**
- 이어하기와 새 장면 시작의 허브.

**진입 경로**
- 사전 조건: 로그인
- 진입 위치: `/works`

**화면 구성**

| 영역 | 요소 | 설명 |
|---|---|---|
| Header | 새 장면 | Compose로 이동 |
| List | 프로젝트 카드 | 썸네일/제목/최근 수정 |

**주요 인터랙션**
1. 카드 클릭 → Studio
2. 새 장면 → Compose

**상태 정의**

| 상태 | 표시 내용 | 가능한 액션 |
|---|---|---|
| 기본 | 프로젝트 목록 | 열기, 새 장면 |
| 로딩 | 스켈레톤 | — |
| 빈 상태 | 아직 작품 없음 | 첫 장면 만들기 |
| 오류 | 목록 로드 실패 | 재시도 |

**권한**
- 본인 프로젝트만

**미결정 사항**
- [ ] 삭제·복제 제공 시점

---

### PG-PS-004 — Share Viewer

- URL: https://app.notion.com/p/3b4346dac456813491a3f9aee73804be
- 화면 ID: PG-PS-004 · 우선순위: P0 · 화면 상태: 진행 중 · 제품: Previz Studio
- 소속 IA 노드: Share Viewer (IA-PS-040)
- 관련 PRD: https://app.notion.com/p/3b4346dac4568103b578dc872027fb53
- 관련 기능 명세: https://app.notion.com/p/3b4346dac4568147a27eefd0075ec856

> **화면 요약:** 링크를 받은 사람이 설치 없이 previz를 재생한다.

**목적**
- unlisted 공유로 피드백 루프를 닫는다. Feed/Remix는 v0.1 제외.

**진입 경로**
- 사전 조건: 유효한 share 토큰
- 진입 위치: `/s/[token]`

**화면 구성**

| 영역 | 요소 | 설명 |
|---|---|---|
| Player | 재생기 | 9:16 previz 재생 |
| Meta | 최소 정보 | 제목·길이 정도 |

**주요 인터랙션**
1. 링크 오픈 → 재생
2. 토큰 폐기 시 접근 불가 안내

**상태 정의**

| 상태 | 표시 내용 | 가능한 액션 |
|---|---|---|
| 기본 | 재생 가능 | 재생 |
| 로딩 | 미디어 로드 | — |
| 빈 상태 | 해당 없음 | — |
| 오류 | 만료·폐기·없음 | — |

**권한**
- 토큰 보유자 (로그인 불필요 가능)

**미결정 사항**
- [ ] 비로그인 시청 허용?

## 누락

없음 — 요청된 9개 페이지(IA 5개, 화면 4개) 모두 1회 시도로 정상 수신됨.
