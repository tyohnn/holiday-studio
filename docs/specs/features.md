# Previz Studio v0.1 — 기능 명세 (Notion mirror)

> 이 문서는 Notion "제품 기획 · 기능 명세 / Features" 데이터소스의 미러입니다. 2026-08-06 기준으로 동기화되었으며, 원본은 각 섹션의 Notion URL을 참고하세요.

## 요약

| ID | 기능명 | 우선순위 | 상태 | Notion URL |
| --- | --- | --- | --- | --- |
| F-PS-001 | Prompt Composer | P0 | 검토 중 | https://app.notion.com/p/3b4346dac456816bbfa1c45304c27f83 |
| F-PS-002 | Scene Planning Agent & Validator | P0 | 검토 중 | https://app.notion.com/p/3b4346dac45681f28be2c9ed37377280 |
| F-PS-003 | 3D Previz Runtime | P0 | 검토 중 | https://app.notion.com/p/3b4346dac456816ba111f47b785c993d |
| F-PS-004 | Shot Timeline & Playback | P0 | 검토 중 | https://app.notion.com/p/3b4346dac4568186b1cfcdd61225fbdc |
| F-PS-005 | Natural-language Revision | P0 | 검토 중 | https://app.notion.com/p/3b4346dac456817d9dfbe11a50d9f3c1 |
| F-PS-006 | Actor ID & Color Tags | P0 | 검토 중 | https://app.notion.com/p/3b4346dac45681829b7cce6550d2d818 |
| F-PS-007 | Version History & Restore | P0 | 검토 중 | https://app.notion.com/p/3b4346dac456813299f9ed39b60faecb |
| F-PS-008 | Guide Video Export | P0 | 검토 중 | https://app.notion.com/p/3b4346dac4568156a12cf88207d424ef |
| F-PS-009 | Unlisted Share | P0 | 검토 중 | https://app.notion.com/p/3b4346dac4568147a27eefd0075ec856 |
| F-PS-010 | Project Library | P0 | 검토 중 | https://app.notion.com/p/3b4346dac45681ef8fdee33778ab3d77 |
| F-PS-011 | Core Product Analytics | P0 | 검토 중 | https://app.notion.com/p/3b4346dac45681f18db8d2b264226b99 |

---

## F-PS-001 · ✍️ Prompt Composer

- **제품 영역:** 장면 생성
- **우선순위:** P0 · **명세 상태:** 검토 중 · **변경 유형:** 신규
- **Notion:** https://app.notion.com/p/3b4346dac456816bbfa1c45304c27f83

> **기능 요약:** 창작자가 빈 3D 캔버스 대신 장면 한 문단으로 프로젝트를 시작한다.

### 목적
- 3D 제작 지식 없이 의도를 입력하고 첫 결과로 이동시킨다.

### 적용 범위

**포함**
- 장면 프롬프트, 분위기, 5~15초 길이
- 예시 프롬프트와 9:16 기본값
- MVP 상한 안내와 제출 중복 방지

**제외**
- 다중 씬 설정, 수동 에셋 선택, 사운드

### 사용자 및 권한
- 익명 또는 로그인 창작자: 입력·생성 가능 정책은 결정 필요
- 타 사용자: private 프로젝트 접근 불가

### 정상 동작
1. 입력 검증
2. 프로젝트 생성 요청
3. 생성 진행 화면으로 이동

### 입력값 및 검증
- prompt: 필수 텍스트, 빈 값 불가
- duration: 5~15초, 기본 8초
- aspect ratio: 9:16 고정
- 3샷·2배우 초과 의도는 agent가 축소

### 상태 정의
- 기본: 예시와 입력
- 로딩: 중복 제출 차단
- 성공: 생성 진행으로 이동
- 실패: 이유와 재시도

### 이벤트 및 측정
- `compose_submitted`, validation failure

### 인수 조건
- [ ] 빈 값·과도한 범위·중복 제출이 안전하게 처리된다.
- [ ] 키보드로 제출 가능하다.
- [ ] 제출 후 프로젝트 id가 생성된다.

### 미결정 사항
- [ ] 생성 전 로그인 여부

---

## F-PS-002 · 🧠 Scene Planning Agent & Validator

- **제품 영역:** 장면 생성
- **우선순위:** P0 · **명세 상태:** 검토 중 · **변경 유형:** 신규
- **Notion:** https://app.notion.com/p/3b4346dac45681f28be2c9ed37377280

> **기능 요약:** 자연어를 런타임이 안전하게 재생할 수 있는 scene graph로 변환하고 검증한다.

### 목적
- agent 자유 텍스트가 아니라 편집 가능한 구조 데이터를 SSOT로 만든다.

### 적용 범위

**포함**
- actor, prop, action, shot, camera, timing 추출
- schema, id reference, 시간 범위 검증
- MVP 상한 축소와 지원 action 보정

**제외**
- 임의 코드 생성, 복잡한 물리·애니메이션

### 정상 동작
1. prompt 분석
2. structured scene graph 생성
3. validator 검사
4. 가능한 오류 repair 1회
5. valid 결과 저장 또는 reason code 반환

### 입력값 및 검증
- scene 1, shots ≤ 3, actors ≤ 2, props ≤ 5
- duration 5~15초
- 지원 action vocabulary만 허용
- 참조 id와 시간 구간이 유효해야 함

### 상태 정의
- parsing, validating, repairing, ready, failed

### 예외 처리
- 구조화 출력 실패
- 지원하지 않는 행동
- dangling reference
- 시간 충돌

### 이벤트 및 측정
- generation stage, valid output rate, repair rate, reason code

### 인수 조건
- [ ] 대표 프롬프트 10개 중 8개 이상 valid output이다.
- [ ] invalid graph는 runtime에 전달되지 않는다.
- [ ] 동일 입력에 안정적인 범위·구조를 생성한다.
- [ ] 실패 원인을 사용자 메시지와 운영 reason code로 분리한다.

---

## F-PS-003 · 🎥 3D Previz Runtime

- **제품 영역:** 3D 프리뷰
- **우선순위:** P0 · **명세 상태:** 검토 중 · **변경 유형:** 신규
- **Notion:** https://app.notion.com/p/3b4346dac456816ba111f47b785c993d

> **기능 요약:** scene graph를 심플 휴머노이드·프리미티브·카메라가 움직이는 3D previz로 결정적으로 재생한다.

### 목적
- 텍스트 의도를 즉시 시각·시간 결과로 확인한다.

### 적용 범위

**포함**
- 9:16 canvas
- 배우 2명, 소품 5개, 샷 3개
- idle, walk, look-at, point, sit
- active camera와 deterministic clock

**제외**
- 고품질 렌더, 정교한 물리, 자유 카메라 편집

### 사용자 및 권한
- 제작자: private preview 재생
- 공유 방문자: 읽기 전용 재생

### 정상 동작
1. valid graph 로드
2. asset과 transform 준비
3. timeline clock 시작
4. action·camera를 시간에 맞게 적용

### 상태 정의
- 로딩, ready, playing, paused, runtime error

### 예외 처리
- asset load 실패는 fallback primitive 사용
- invalid graph는 실행하지 않고 복구 안내

### 데이터 규칙
- runtime은 scene graph를 임의 변경하지 않는다.
- 같은 버전은 같은 timeline 결과를 재생한다.

### 이벤트 및 측정
- `first_preview_ready`, `preview_played`, runtime error

### 인수 조건
- [ ] 고정 fixture 3개가 동일하게 재생된다.
- [ ] 샷 전환과 action 타이밍이 graph와 일치한다.
- [ ] 최신 Chrome·Safari 핵심 흐름을 통과한다.
- [ ] 오류가 프로젝트 데이터를 손상시키지 않는다.

---

## F-PS-004 · ⏱️ Shot Timeline & Playback

- **제품 영역:** 3D 프리뷰
- **우선순위:** P0 · **명세 상태:** 검토 중 · **변경 유형:** 신규
- **Notion:** https://app.notion.com/p/3b4346dac4568186b1cfcdd61225fbdc

> **기능 요약:** 사용자가 샷 순서·길이·현재 위치를 이해하고 원하는 구간을 재생한다.

### 적용 범위

**포함**
- play, pause, restart, scrub
- 샷 최대 3개와 길이
- 현재 샷·현재 시간·전체 시간

**제외**
- 드래그 재배열, 키프레임 편집, 멀티트랙

### 정상 동작
1. scene graph의 shot range 표시
2. playback clock과 cursor 동기화
3. 사용자 조작을 runtime에 전달

### 상태 정의
- ready, playing, paused, ended

### 입력값 및 검증
- scrub 0~duration 범위
- 겹치거나 비는 shot range는 validator에서 차단

### 이벤트 및 측정
- play, restart, scrub 사용

### 인수 조건
- [ ] cursor, 현재 샷, 3D frame이 동기화된다.
- [ ] 끝에서 다시 재생할 수 있다.
- [ ] 키보드 조작과 명확한 focus 상태를 제공한다.

---

## F-PS-005 · 💬 Natural-language Revision

- **제품 영역:** 자연어 수정
- **우선순위:** P0 · **명세 상태:** 검토 중 · **변경 유형:** 신규
- **Notion:** https://app.notion.com/p/3b4346dac456817d9dfbe11a50d9f3c1

> **기능 요약:** 사용자가 카메라·배우 동선·타이밍을 말로 요청하면 관련 scene graph 노드만 안전하게 patch한다.

### 목적
- 수동 3D 조작 없이 의도→재생→수정 루프를 닫는다.

### 적용 범위

**포함**
- camera: 거리, 각도, shot type
- blocking: 위치, 방향, 접근, 바라보기, 기본 제스처
- timing: shot/action duration
- patch validation과 적용 결과 설명

**제외**
- 복잡한 액션, 전체 스타일 생성, 수동 gizmo

### 정상 동작
1. revision intent와 대상 추출
2. 최소 patch 생성
3. merged graph 검증
4. 새 버전 저장
5. 영향 구간 재생

### 상태 정의
- 입력, interpreting, validating, applied, failed

### 예외 처리
- 모호한 요청은 적용 해석 표시
- unsupported intent는 가능한 vocabulary 제안
- validation 실패는 기존 버전 유지

### 데이터 규칙
- actor id 불변
- 명시하지 않은 노드 변경 금지
- duration 5~15초 유지

### 이벤트 및 측정
- `revision_requested`, type, success, failure reason, changed node count

### 인수 조건
- [ ] camera, blocking, timing 회귀 시나리오를 통과한다.
- [ ] 관련 없는 샷·actor가 바뀌지 않는다.
- [ ] patch 성공률 80% 이상을 측정할 수 있다.
- [ ] 실패 후 원본 버전이 그대로 재생된다.

---

## F-PS-006 · 🏷️ Actor ID & Color Tags

- **제품 영역:** 3D 프리뷰
- **우선순위:** P0 · **명세 상태:** 검토 중 · **변경 유형:** 신규
- **Notion:** https://app.notion.com/p/3b4346dac45681829b7cce6550d2d818

> **기능 요약:** 각 배우의 불변 ID와 색·라벨을 유지해 수정과 후속 영상 생성에서 같은 인물로 매핑한다.

### 적용 범위

**포함**
- actor id, display label, color tag
- preview와 export의 동일 mapping
- 색각 접근성을 위한 라벨·패턴

**제외**
- 인물 이미지 업로드, 얼굴 일관성 생성

### 정상 동작
1. 생성 시 actor id와 tag 할당
2. revision patch에서 id 보존
3. preview와 export에 mapping 적용

### 입력값 및 검증
- 프로젝트 내 actor id 고유
- color tag 중복 금지
- 색만으로 의미 전달 금지

### 인수 조건
- [ ] 생성·수정·복원 후 actor id가 유지된다.
- [ ] 두 배우가 시각적·텍스트로 구분된다.
- [ ] export가 같은 mapping을 사용한다.

---

## F-PS-007 · ↩️ Version History & Restore

- **제품 영역:** 자연어 수정
- **우선순위:** P0 · **명세 상태:** 검토 중 · **변경 유형:** 신규
- **Notion:** https://app.notion.com/p/3b4346dac456813299f9ed39b60faecb

> **기능 요약:** 성공한 생성·수정 scene graph를 버전으로 보존하고 비파괴적으로 복원한다.

### 적용 범위

**포함**
- 생성·patch 성공 시 snapshot
- 현재 버전 표시
- 직전 버전 복원

**제외**
- branch, merge, 협업 충돌, 버전 이름 지정

### 정상 동작
1. valid graph 저장
2. version sequence 갱신
3. restore 요청 시 과거 graph를 새 version으로 복제

### 상태 정의
- saving, saved, save failed, restoring, restored

### 데이터 규칙
- 기존 version 불변
- 프로젝트 소유자만 복원
- 실패한 patch는 version 생성 안 함

### 인수 조건
- [ ] 직전 버전을 복원하고 다시 재생할 수 있다.
- [ ] 복원이 기존 이력을 삭제하지 않는다.
- [ ] 저장 실패가 현재 성공 버전을 손상시키지 않는다.

---

## F-PS-008 · 📤 Guide Video Export

- **제품 영역:** 내보내기·공유
- **우선순위:** P0 · **명세 상태:** 검토 중 · **변경 유형:** 신규
- **Notion:** https://app.notion.com/p/3b4346dac4568156a12cf88207d424ef

> **기능 요약:** 현재 scene version을 외부 영상 생성 모델에 넣을 수 있는 9:16 MP4 guide video로 만든다.

### 적용 범위

**포함**
- 현재 version export
- 9:16, 5~15초, 무음, 일관된 frame rate
- 진행·성공·실패·재시도

**제외**
- 외부 영상 모델 호출, 사운드, 편집 코덱 옵션

### 정상 동작
1. export 요청과 version 고정
2. capture/render
3. 파일 저장
4. 다운로드 URL 제공

### 상태 정의
- idle, queued, rendering, ready, failed, expired

### 예외 처리
- 렌더 실패, timeout, 저장 실패, URL 만료

### 데이터 규칙
- export는 요청 당시 immutable version을 사용
- 파일 보존 기간과 삭제 정책은 결정 필요
- 비밀키를 클라이언트에 노출하지 않음

### 이벤트 및 측정
- `export_started`, `export_succeeded`, `export_failed`, duration

### 인수 조건
- [ ] Chrome·Safari에서 재생 가능한 MP4다.
- [ ] 화면 비율·길이·frame rate 조건을 만족한다.
- [ ] 실패 후 프로젝트 손상 없이 재시도한다.

### 미결정 사항
- [ ] client capture와 server render
- [ ] export 파일 보존 기간

---

## F-PS-009 · 🔗 Unlisted Share

- **제품 영역:** 내보내기·공유
- **우선순위:** P0 · **명세 상태:** 검토 중 · **변경 유형:** 신규
- **Notion:** https://app.notion.com/p/3b4346dac4568147a27eefd0075ec856

> **기능 요약:** 제작자가 private previz의 특정 버전을 로그인 없는 읽기 전용 링크로 공유한다.

### 적용 범위

**포함**
- 명시적 share 생성
- 추측하기 어려운 token
- 익명 재생
- token 비활성화

**제외**
- 검색 노출, 피드, 댓글, 좋아요, remix

### 사용자 및 권한
- 소유자: 생성·조회·비활성화
- 방문자: 선택 version 재생만

### 정상 동작
1. 소유자가 version 공유
2. share token 발급
3. 방문자가 링크로 read-only player 열기

### 상태 정의
- private, active, revoked, unavailable

### 예외 처리
- 잘못된 token, revoked token, 삭제된 project

### 데이터 규칙
- 원본 private metadata와 편집 API 미노출
- token은 로그에 평문 노출하지 않음
- share view만 분석

### 이벤트 및 측정
- `share_created`, `share_viewed`, `share_revoked`

### 인수 조건
- [ ] 방문자가 로그인 없이 재생한다.
- [ ] 방문자는 편집·원본 graph 접근이 불가능하다.
- [ ] 비활성화 직후 링크 접근이 차단된다.

---

## F-PS-010 · 🗂️ Project Library

- **제품 영역:** 프로젝트
- **우선순위:** P0 · **명세 상태:** 검토 중 · **변경 유형:** 신규
- **Notion:** https://app.notion.com/p/3b4346dac45681ef8fdee33778ab3d77

> **기능 요약:** 창작자가 자신의 프로젝트를 저장하고 최근 작업을 다시 연다.

### 적용 범위

**포함**
- 프로젝트 목록, 이름, 썸네일, 최근 변경, 상태
- 열기, 이름 변경, 삭제
- 최신 성공 version 로드

**제외**
- 폴더, 팀 협업, 공유 권한 관리

### 사용자 및 권한
- 로그인 소유자만 CRUD
- share 방문자는 목록 접근 불가

### 상태 정의
- loading, empty, ready, failed
- project: draft, ready, export failed

### 예외 처리
- 권한 없음, 삭제된 project, 저장 실패

### 데이터 규칙
- 소유자 기준 격리
- 삭제 전 확인
- 삭제·복구 보존 정책 결정 필요

### 이벤트 및 측정
- project opened, renamed, deleted, empty CTA

### 인수 조건
- [ ] 최근 수정 순으로 목록이 표시된다.
- [ ] 최신 성공 version을 다시 재생한다.
- [ ] 빈 상태와 오류 상태가 있다.
- [ ] 타 사용자 프로젝트에 접근할 수 없다.

---

## F-PS-011 · 📈 Core Product Analytics

- **제품 영역:** 공통
- **우선순위:** P0 · **명세 상태:** 검토 중 · **변경 유형:** 신규
- **Notion:** https://app.notion.com/p/3b4346dac45681f18db8d2b264226b99

> **기능 요약:** 핵심 funnel과 실패 원인을 측정해 MVP 가설의 go/no-go를 판단한다.

### 목적
- 사용자가 첫 결과를 보고 반복·export·share하는지 검증한다.

### 적용 범위

**포함**
- Compose → First Preview → 2nd Revision → Export/Share funnel
- generation·revision failure reason
- time-to-first-preview와 patch latency

**제외**
- 광고 추적, 공개 프로필 분석, 프롬프트 원문 수집

### 이벤트
- `compose_submitted`
- `scene_generation_started`, `first_preview_ready`
- `preview_played`
- `revision_requested`, `revision_succeeded`, `revision_failed`
- `version_restored`
- `export_started`, `export_succeeded`, `export_failed`
- `share_created`, `share_viewed`

### 데이터 규칙
- 안정적인 anonymous/user/project/session id 정책
- 프롬프트 원문 대신 길이·범위·reason code 중심
- 민감 정보와 비밀키 수집 금지
- 보존 기간 결정 필요

### 인수 조건
- [ ] 핵심 funnel을 cohort로 계산할 수 있다.
- [ ] 생성·수정 실패 단계를 reason code로 분류한다.
- [ ] 중복 이벤트를 식별할 수 있다.
- [ ] 개발·테스트 이벤트를 운영 지표에서 분리한다.

### 미결정 사항
- [ ] 분석 도구와 데이터 보존 기간
