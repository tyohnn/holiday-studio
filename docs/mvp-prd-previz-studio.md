# MVP PRD: Previz Studio

| Field | Value |
| --- | --- |
| Status | Draft MVP |
| Product working name | Previz Studio |
| Parent project | holiday-studio |
| Exploration log | [Notion 문서 DB](https://app.notion.com/p/paxhumana/3b3346dac45680ee9c7cfb083e706704?v=3b3346dac45680d485b0000c26026e9f&source=copy_link) |
| Last updated | 2026-08-06 |

---

## 1. One-liner

**에이전트 주도 previz로 숏폼·숏드라마를 만들고, 공유·리믹스로 퍼뜨리는 웹 스튜디오.**

텍스트로 의도를 말하면 에이전트가 카메라·블로킹·타이밍이 있는 3D previz를 만들고, 사용자는 말로 고친 뒤 생성 모델로 외형을 입혀 공유한다.

---

## 2. Problem

고퀄리티 스토리 영상(숏폼, 숏드라마, 시네마틱)을 만들려면 툴과 역할이 심하게 쪼개진다.

- 시나리오 → 문서
- 콘티 → 그림/보드
- 카메라·연출 → Blender 등 DCC
- 외형 → 렌더 또는 영상 생성 모델
- 공유 → 별도 SNS

각 단계는 강력하지만 **의도 → 재생 가능한 결과** 루프가 느리고 끊긴다.  
비전문가는 “상상한 장면”이 움직이기 전에 포기한다.

한편 최근 워크플로우는 이렇게 바뀌고 있다.

1. Blender 등에서 **기본 에셋·리깅·카메라**로 3D previz(러프 영상)를 만든다.
2. 그 영상을 Seedance 등 **영상 생성 모델의 guide/reference**로 넣는다.
3. 모델이 **3D 구조(카메라·블로킹)를 살린 고퀄 생성 영상**을 만든다.

가설: 시네마틱·숏폼에서는 비싼 하이폴리 3D 에셋보다 **연출 구조**가 병목이다.  
3D 툴의 역할은 풀 렌더가 아니라 **카메라 워킹 + 간단 previz + ID 패스**면 충분할 수 있다.

---

## 3. Insight / Product thesis

도파민은 “내가 3D를 조작했다”가 아니라 **“말한 대로 장면이 움직였다”**에서 나온다.

따라서 MVP의 중심은 웹 Blender 라이트가 아니다.

> **에이전트가 previz를 만들고, 사용자는 텍스트로 수정하며, 결과 영상을 공유·리믹스한다.**

3D 뷰어는 주 도구가 아니라 **에이전트 결과물을 보고 고치는 캔버스**다.

게임용 실시간 3D·물리·인터랙션은 별도 트랙으로 남긴다. 이 MVP는 **영상/숏드라마**에 집중한다.

---

## 4. Goals

### Primary

1. 비전문가도 **텍스트만으로** 첫 previz 영상을 만든다.
2. **수정이 쉬워** 같은 세션에서 여러 번 반복한다.
3. 결과물을 **공유**하고, 타인이 **리믹스**할 수 있다.

### Secondary

4. previz를 guide로 써서 생성 모델 룩업(외형 입히기)까지 한 번 닫아 본다.
5. 캐릭터 색 태그(ID)로 A/B 인물 레퍼런스 매칭을 검증한다.

### Non-goals (MVP 제외)

- Blender/Unity/Unreal 대체
- 하이폴리 에셋 제작·마켓플레이스
- 풀 SNS (팔로우 그래프, 라이브, DM 등)
- 게임 플레이어블 빌드 / 물리 엔진
- 장편 시리즈·세계관 DB 완전체

---

## 5. Target users

### Primary (MVP)

- 숏폼·숏드라마를 만들고 싶지만 3D/편집 툴에 익숙하지 않은 스토리텔러
- “아이디어는 있는데 영상으로 못 만드는” 개인 창작자

### Secondary

- 콘티/프리비즈를 빨리 돌려보고 싶은 인디 팀
- 생성 영상 워크플로우를 실험하는 크리에이터

### Anti-user (지금은 아닌)

- 최종 시네마틱 렌더 퀄리티만 필요한 VFX 프로
- 실시간 게임 레벨 디자이너 (나중 트랙)

---

## 6. Terminology

| Term | Meaning |
| --- | --- |
| Storyboard / 콘티 | 2D 컷 그림 |
| Animatic | 시간에 묶인 러프 영상 |
| **Previz** | 그레이박스·간단 리깅·카메라로 찍은 3D 러프 영상 (이 제품의 핵심 산출물) |
| Layout / Blocking | 카메라·포즈·동선·타이밍 |
| Guide / control video | 생성 모델에 넣는 구조 레퍼런스 영상 |
| ID / color tag | 캐릭터·오브젝트 구분용 색 코딩 패스 (예: 빨강=A, 파랑=B) |
| Look-up | previz 구조를 유지한 채 생성 모델로 외형·스타일을 입히는 단계 |
| Remix | 공유된 작품의 구조/스크립트를 가져와 내 캐릭터·톤으로 다시 생성 |

---

## 7. Core loop (must feel like Claude Code)

1. **의도 입력** — 짧은 텍스트(장면, 인물, 분위기, 길이)
2. **에이전트 생성** — 스켈레톤/프리미티브 씬 + 카메라 + 타이밍 + 색 태그
3. **즉시 재생** — 웹에서 previz 영상/실시간 프리뷰
4. **텍스트 수정** — “카메라 더 가까이”, “B를 왼쪽으로”, “컷 하나 더”
5. **다시 재생**
6. **(옵션) Look-up** — guide video + 인물 이미지 레퍼런스로 생성 영상
7. **공유 / 리믹스** — 링크, 피드, “이 구조로 다시 만들기”

성공의 감각: **첫 재생까지가 짧고**, 수정마다 결과가 바로 바뀐다.

---

## 8. MVP scope

### 8.1 Must have (P0)

#### A. Agent-first creation

- 텍스트 프롬프트 → previz 프로젝트 생성
- 기본 샷 구성: 1~N컷, 각 컷에 카메라·피사체·대략 길이
- 사람 = 스켈레톤/심플 휴머노이드, 환경 = 박스·원기둥·평면 등 프리미티브
- 캐릭터별 **고유 색 태그** 자동 부여

#### B. Playback & iterate

- 웹 3D 캔버스 또는 렌더된 previz 영상 재생
- 채팅/텍스트로 수정 요청 → 씬 업데이트 → 재재생
- 히스토리: 최근 버전으로 되돌리기 (최소)

#### C. Export guide video

- previz를 mp4 등으로보내기 (생성 모델 입력용)
- 가능하면 **컬러 ID 패스** 또는 태그 메타데이터 동봉

#### D. Lightweight share + remix

- 작품 공개 링크
- 피드(최신/추천 단순 목록)
- **Remix**: 원본 스크립트/샷 구조를 복사해 새 프로젝트 시작
- 원작 크레딧 표시

### 8.2 Should have (P1, MVP에 넣되 얇게)

- 인물 레퍼런스 이미지 업로드 (A/B 매칭)
- 외부 영상 생성 모델 연동 1종 (예: Seedance 또는 동급)으로 look-up 1회
- 세로(9:16) 숏폼 프리셋

### 8.3 Nice to have (P2, 이후)

- 수동 기즈모 편집(카메라/캐릭터 드래그) — 고급 모드
- 사운드/대사 트랙
- 세계관·캐릭터 라이브러리
- 팔로우, 좋아요 외 소셜 그래프
- Blender export

---

## 9. User journeys

### Journey 1 — First wow (신규)

1. 랜딩에서 “장면 설명하기” 입력  
   예: `비 오는 골목, 빨간 코트 여자와 파란 우산 남자가 마주친다. 긴장감. 8초.`
2. 에이전트가 10~30초 안에 previz 생성
3. 재생 → “와 움직인다”
4. `카메라를 남자 어깨 뒤로` 수정 → 재생성/패치
5. 공유 링크로 친구에게 보냄

### Journey 2 — Look-up

1. previz 확정
2. 빨강=여자 레퍼런스, 파랑=남자 레퍼런스 업로드
3. 생성 모델 실행
4. 구조는 유지되고 외형이 입혀진 숏폼 확인
5. 게시

### Journey 3 — Remix

1. 피드에서 인기 숏드라마 클릭
2. “이 구조로 다시 만들기”
3. 내 캐릭터 레퍼런스만 바꿔 재생성
4. 새 버전 게시 (원작 링크 유지)

---

## 10. UX principles

1. **텍스트가 기본 입력**, 3D 조작은 선택.
2. 첫 화면은 대시보드가 아니라 **한 줄 입력 → 결과**.
3. 에이전트 작업 중에도 **진행 상태와 중간 프리뷰**를 보여 도파민을 끊지 않는다.
4. 수정은 전체 재생성보다 **가능한 한 로컬 패치** (카메라만, 한 컷만).
5. 공유 단위는 파일보다 **재생 가능한 작품 페이지**.
6. 실패해도 “다시 말해 보세요”로 루프를 유지한다 (Claude Code 감각).

---

## 11. Information architecture (MVP screens)

1. **Home / Compose** — 프롬프트 입력, 예시 칩
2. **Studio** — 프리뷰 + 에이전트 채팅 + 샷 타임라인
3. **Look-up** — 레퍼런스 매칭, 생성 실행, 결과 비교
4. **Share page** — 임베드 플레이어, remix CTA, 원작 정보
5. **Feed** — 공개 작품 리스트 (단순)
6. **My works** — 내 프로젝트 목록

---

## 12. Success metrics

### Activation

- Time-to-first-previz (목표: 첫 방문 기준 **3분 이내** 재생)
- Prompt → first play 성공률

### Engagement

- 세션당 수정 횟수 (목표: 평균 **2회 이상**)
- previz 완료율 / look-up 시도율

### Sharing

- 공개율, 링크 클릭률
- Remix rate (조회 대비 remix 시작)

### Quality signals (정성)

- “블렌더 없이 연출이 된다”는 반응
- guide 준수 정도 (카메라/블로킹이 생성 결과에서 유지되는가)
- 색 태그 → 인물 일관성

### Kill / pivot criteria

다음이면 가설을 수정한다.

- 텍스트→previz가 느려서 루프가 깨짐
- 수정 UX가 사실상 전체 재생성뿐이라 피로함
- guide video가 생성 모델에서 구조를 거의 못 지킴
- 공유는 되지만 remix가 안 일어남 (재창작 가치가 없음)

---

## 13. Technical direction (non-binding)

스택은 확정하지 않는다. MVP 검증에 유리한 방향만 적는다.

- **Web app**: 프롬프트, 스튜디오, 공유/피드
- **Realtime 3D**: Three.js / React Three Fiber 등 — 스켈레톤·프리미티브·카메라
- **Agent**: 씬 그래프(JSON) 생성·패치. 렌더 명령이 아니라 **구조 데이터**를 만듦
- **Scene graph**: shots[], cameras[], actors[] (id, colorTag, pose/anim), props[]
- **Export**: client 또는 server에서 previz mp4 + optional ID mask
- **Look-up**: 외부 video gen API 1종 연동
- **Share**: 작품 메타 + scene graph 스냅샷 (remix용)

중요: 에이전트 출력의 SSOT는 픽셀이 아니라 **편집 가능한 씬 그래프**다.

---

## 14. Risks & open questions

| Risk / Question | Notes |
| --- | --- |
| 영상 생성 모델의 guide 준수력 | 제품 성패에 직접 영향. 초기에 실측 필요 |
| 색 태그 매칭 품질 | 모델/프롬프트 제약에 따라 약할 수 있음 |
| 에이전트 씬 품질 | 연출이 밋밋하면 도파민 실패 |
| 비용 | look-up API 비용, 렌더 비용 |
| 저작권/초상권 | 레퍼런스 이미지·리믹스 정책 필요 |
| “플랫폼” 범위 | SNS 욕심으로 제작 루프 검증이 밀리면 실패 |

Open questions:

1. previz는 실시간 재생이 기본인가, mp4 렌더가 기본인가?
2. 첫 타깃 비율은 9:16만인가, 16:9도인가?
3. look-up을 MVP 필수에 넣을 것인가, P1로 미룰 것인가?
4. 로그인 없는 공유 가능한가?

권장 기본값: **9:16 우선**, look-up은 **P1이지만 첫 스프린트에 얇게 포함**, 공유는 **링크 + remix**만.

---

## 15. Phased delivery

### Phase 0 — Spike (수일)

- 수동 씬 그래프 → 웹 프리뷰
- 텍스트 → 씬 그래프 에이전트 1회
- previz mp4 1개 export
- 외부 모델에 guide로 넣어 구조 유지 여부 실측

### Phase 1 — Closed MVP

- Compose → Studio 수정 루프
- Export + 색 태그
- 작품 링크 공유
- 내 작품 목록

### Phase 2 — Look-up + Feed

- 레퍼런스 매칭
- 생성 모델 1종
- 공개 피드 + remix

### Phase 3 — Growth hooks (post-MVP)

- 템플릿/장르 칩
- 사운드, 자막
- 고급 수동 편집
- 세계관/캐릭터 라이브러리 (holiday-studio 다음 쐐기)

---

## 16. MVP definition of done

다음이면 “완전한 형태 MVP”로 본다.

- [ ] 텍스트만으로 previz가 생성되고 웹에서 재생된다
- [ ] 텍스트 수정으로 카메라/컷/블로킹이 바뀌고 다시 재생된다
- [ ] 스켈레톤·프리미티브·캐릭터 색 태그가 동작한다
- [ ] previz(및 가능하면 ID 정보)를보내 생성 모델 입력으로 쓸 수 있다
- [ ] 공개 링크로 재생할 수 있다
- [ ] remix로 타인의 구조를 복제해 새 작품을 시작할 수 있다
- [ ] 위 성공 지표를 측정할 최소 로깅이 있다

---

## 17. Positioning

| 비교 | Previz Studio |
| --- | --- |
| Blender | 전문가 DCC. 우리는 에이전트 연출 구조 |
| CapCut 등 편집기 | 이미 찍힌 영상 편집. 우리는 없는 장면을 구조부터 생성 |
| 순수 텍스트→비디오 | 연출 제어가 약함. 우리는 previz로 구조를 고정 |
| TikTok | 소비·배포. 우리는 제작 + 가벼운 공유/리믹스 |

포지션 한 줄:

> **숏드라마를 위한 에이전트 Previz Studio — 말로 연출하고, 구조는 3D로, 외형은 생성 모델로, 확산은 리믹스로.**
