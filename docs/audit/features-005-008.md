# F-PS-005~008 구현 감사 (읽기 전용)

- 감사일: 2026-08-07
- 대상: Notion Features DB (`collection://a63346da-c456-835a-992e-872dc97494ee`) 원본 페이지 4건
  - F-PS-005 · https://app.notion.com/p/3b4346dac456817d9dfbe11a50d9f3c1
  - F-PS-006 · https://app.notion.com/p/3b4346dac45681829b7cce6550d2d818
  - F-PS-007 · https://app.notion.com/p/3b4346dac456813299f9ed39b60faecb
  - F-PS-008 · https://app.notion.com/p/3b4346dac4568156a12cf88207d424ef
- **`docs/specs/features.md` 대비 drift**: 없음. 네 기능 모두 인수 조건 문구, 적용 범위, 상태 정의, 데이터 규칙이 Notion 원본과 미러 파일에서 완전히 일치했다 (2026-08-06 동기화 시점 기준 최신).
- 판정 기준: **충족**(구현 + 그 조건을 실제로 검증하는 assertion 존재) / **부분**(구현됐지만 미검증 또는 간접 검증만 존재) / **미충족**(구현 없음) / **검증불가**(이 환경에서 판단 불가 — API 키, 실브라우저, GPU 필요).

## 요약 표

| 기능 ID | 인수 조건 | 판정 | 근거 |
| --- | --- | --- | --- |
| F-PS-005 | camera, blocking, timing 회귀 시나리오를 통과한다 | 부분 | camera·timing은 `packages/scene-graph/tests/patch.test.ts` (set_camera_framing, add_shot/remove_shot 등)로 강하게 커버. blocking 3종(`move_actor`/`nudge_actor`/`face_actor`)은 `packages/agent/tests/patch-schema.test.ts:15-21`에서 **스키마 파싱만** 검증되고, 실제 이동/회전 수학을 검증하는 semantic 테스트가 없다 |
| F-PS-005 | 관련 없는 샷·actor가 바뀌지 않는다 | 충족 | `packages/scene-graph/tests/patch.test.ts:12` "camera-only op", `:34` "actor rename op", `:56` "I-11" — camera-only patch가 actors/props/beats를 deep-equal로 보존함을 직접 assert |
| F-PS-005 | patch 성공률 80% 이상을 측정할 수 있다 | 미충족 | `revision_requested`/`revision_succeeded`/`revision_failed` 이벤트가 코드베이스 어디에도 없음 (전체 grep 0건). `reasonCode`/`operatorMessage` 분리(`packages/agent/src/reason-codes.ts`)는 측정을 위한 기초 구조일 뿐, 실제 발행·집계 파이프라인은 존재하지 않는다 |
| F-PS-005 | 실패 후 원본 버전이 그대로 재생된다 | 충족 | `packages/scene-graph/src/patch.ts:576-601` `applyPatch`가 실패 시 원본을 반환. `packages/agent/tests/revise-scene.test.ts:72` `expect(graph).toEqual(baseGraph())`, `apps/web/tests/scene-workflow.test.ts:215` "실패 후 원본 버전이 그대로 재생된다" — `listVersionsMock`/`appendVersionMock`가 호출되지 않음을 assert |
| F-PS-006 | 생성·수정·복원 후 actor id가 유지된다 | 충족 | 3구간 각각 테스트로 커버: 생성 — `packages/scene-graph/tests/materialize.test.ts:145` "assigns actor_a/actor_b ids"; 수정 — `packages/scene-graph/tests/patch.test.ts:56` "I-11 · applyPatch never touches actor.id"; 복원 — `packages/storage/tests/versions.test.ts:242,262` "actor ids preserved" |
| F-PS-006 | 두 배우가 시각적·텍스트로 구분된다 | 충족 | `apps/web/components/studio/actor-legend.tsx:12-32` — colorTag.hex(시각) + label(A/B, 텍스트) + name을 함께 렌더링. `packages/scene-graph/tests/validate.test.ts:182` "colorTag.key must be unique across actors"로 색상 중복도 차단 |
| F-PS-006 | export가 같은 mapping을 사용한다 | 충족 | `packages/previz-runtime/tests/capture-encode.test.ts:156-179` "actor identity sidecar mirrors graph.actors' id/label/colorTag.hex exactly" — sidecar가 graph.actors와 정확히 일치함을 `toStrictEqual`로 assert |
| F-PS-007 | 직전 버전을 복원하고 다시 재생할 수 있다 | 충족 | `packages/scene-graph/src/version.ts:72-96` `restoreForward`. `packages/storage/tests/versions.test.ts:242` "restores an older graph as a brand-new latest version" — seq/origin/graph 모두 assert. UI 배선: `apps/web/components/studio/agent-chat-panel.tsx:125` `restoreVersionAction` 버튼 존재 |
| F-PS-007 | 복원이 기존 이력을 삭제하지 않는다 | 충족 | `packages/storage/tests/versions.test.ts:267` — 복원 후 `history.value`가 `[v1, v2, restored]` 3개 모두 남아있음을 assert. DB 레벨도 이중 방어: `:122,145` UPDATE/DELETE가 append-only 트리거+권한으로 거부됨을 raw client로 직접 검증 |
| F-PS-007 | 저장 실패가 현재 성공 버전을 손상시키지 않는다 | 충족 | `packages/storage/tests/versions.test.ts:79` "seq conflict is rejected and existing versions are untouched" (DB unique 제약). `apps/web/tests/scene-workflow.test.ts:113` "appendVersion 실패는 storage_error로 매핑되고" — 실패해도 이전 버전 무결 |
| F-PS-008 | Chrome·Safari에서 재생 가능한 MP4다 | 검증불가 | 인코더 출력(`avc1.640028`, mp4-muxer)은 `packages/previz-runtime/tests/capture-encode.test.ts:32` 등에서 fake VideoEncoder/VideoFrame으로 구조적으로만 검증. 실제 Chrome/Safari에서의 재생 가능 여부를 확인하는 e2e/브라우저 테스트가 저장소에 전무 (Playwright 등 미설치) — 실브라우저 필요 |
| F-PS-008 | 화면 비율·길이·frame rate 조건을 만족한다 | 충족 | `packages/previz-runtime/src/capture/constants.ts:9-17` (1080x1920, 24fps 고정). `capture-encode.test.ts:76-125`에서 해상도/aspect가 export 중 강제되고 원복됨을 assert. 5~15초 길이는 `packages/scene-graph/src/clamp.ts` + `packages/scene-graph/tests/clamp.test.ts:212,232`(비례 축소/확대)로 상위에서 보장 |
| F-PS-008 | 실패 후 프로젝트 손상 없이 재시도한다 | 충족(패키지 레벨) / 부분(앱 통합) | `packages/previz-runtime/tests/capture-errors.test.ts:52` "graph untouched", `:73` "retry with a working encoder still succeeds" — 재시도 안전성은 잘 검증됨. 그러나 **`apps/web`에 export 버튼/진행률 UI가 아예 없다** — 아래 갭 참조 |

## F-PS-005 · Natural-language Revision

**핵심 구현**: `packages/scene-graph/src/patch.ts` (`applyPatch` 파이프라인: apply → normalize → clamp → validate, 실패 시 전량 롤백), `packages/agent/src/revise-scene.ts` (`PatchOp[]`만 출력하도록 구조적으로 강제).

- AC1(회귀 시나리오)은 camera/timing 계열은 두텁게 테스트되지만, blocking 3종 op(`move_actor`, `nudge_actor`, `face_actor`)의 실제 좌표/회전 계산은 `patch-schema.test.ts`가 스키마 파싱만 확인할 뿐 세만틱 정확성(예: `nudge_actor`의 forward/right 벡터 계산, `face_actor`의 `forwardToYaw` 결과)을 assert하는 테스트가 없다. `patch.ts:157`에서 `move_actor`가 등장하지만 이는 "무관한 카메라 재해석" 테스트의 부산물이지 move_actor 자체의 정확성 검증이 아니다.
- AC3(80% 성공률 측정 가능)은 텔레메트리 자체가 없어 미충족. 스펙의 "이벤트 및 측정" 섹션(`revision_requested`, type, success, failure reason, changed node count)에 대응하는 코드가 `apps/web`, `packages/agent`, `packages/scene-graph` 어디에도 없다(grep 0건). `packages/agent/src/reason-codes.ts`의 reasonCode/operatorMessage 분리는 향후 로깅의 기초는 되지만, "측정할 수 있다"는 조건 자체를 충족하지 못한다.
- `packages/agent/tests-model/representative-prompts.test.ts`는 F-PS-002용(생성 8/10 게이트)이며 `ANTHROPIC_API_KEY` 없으면 `describe.skipIf`로 전체 스킵된다 — F-PS-005의 patch 성공률에 대응하는 동등한 harness는 존재하지 않는다.

## F-PS-006 · Actor ID & Color Tags

**핵심 구현**: `packages/scene-graph/src/schema.ts:47,140-156` (`ActorIdSchema` = 닫힌 2값 enum, `ActorLabelSchema` A/B, `colorTag`), `packages/scene-graph/src/validate.ts:347-369` (colorTag.key 유일성, I-11), `apps/web/components/studio/actor-legend.tsx`.

- 생성·수정·복원 3구간이 각각 독립 테스트 파일에서 검증되어 하나의 e2e 테스트로 묶여있지는 않지만, 세 구간을 합치면 루프 전체가 충분히 커버된다.
- "색만으로 의미 전달 금지"는 `actor-legend.tsx`가 label(A/B) + name을 색과 함께 렌더링해 충족하며, `ActorRig.tsx`도 동일 규칙을 따른다고 파일 헤더에 명시(직접 확인은 안 했으나 legend와 동일 패턴).
- export 쪽 매핑 일치는 `capture-encode.test.ts`의 sidecar 테스트가 `toStrictEqual`로 정확히 검증 — 강한 근거.

## F-PS-007 · Version History & Restore

**핵심 구현**: `packages/scene-graph/src/version.ts` (`createVersion`, `restoreForward` — 순수 함수, history 불변), `packages/storage/src/project-store.ts:220-249` (`restoreVersion` — `requireOwnedProject`로 소유자 검증 후 storage 계층에서 restore 실행).

- "프로젝트 소유자만 복원"은 `requireOwnedProject` 게이트로 구현되어 있고, `versions.test.ts:292` "a second session cannot restore another session's version"이 직접 검증 — 강한 근거.
- append-only 불변성은 애플리케이션 레벨(코드가 update/delete API 자체를 제공 안 함) + DB 레벨(트리거+권한 이중 방어)로 되어 있고, 두 레벨 다 raw client로 직접 검증됨(`versions.test.ts:119-164`) — 이 저장소에서 가장 견고하게 테스트된 인수 조건군.
- 세 인수 조건 모두 **충족**. 유일한 한계는 이 테스트들이 로컬 Supabase Docker 스택(`ensureStackReachable`)을 요구한다는 점 — 이 환경에서 실제로 `pnpm test`를 실행해 초록을 확인하지는 않았음(정적 코드 리딩 기반 판정). 스택이 없으면 이 파일 전체가 스킵/실패할 수 있어, "실행한 출력으로 확인"이라는 저장소 규율 기준으로는 이 감사가 **코드 정합성 확인**이지 **그린 실행 확인**은 아님을 밝힌다.

## F-PS-008 · Guide Video Export

**핵심 구현**: `packages/previz-runtime/src/capture/encode.ts` (WebCodecs 경로, mp4-muxer 실사용), `capture/capability.ts` (avc1 → webm → unsupported 3단 폴백), `capture/constants.ts` (1080x1920/24fps/avc1.640028 고정).

- 패키지 레벨 테스트는 매우 두텁다: 프레임 수, 진행률, 해상도 강제/원복, 실패 타입, 재시도 성공까지 전부 fake(WebCodecs/three.js 더블)로 검증됨.
- **가장 심각한 갭**: `apps/web`에 export 관련 코드가 전혀 없다. `apps/web/app/api/studio/[projectId]/`에는 `generate`, `revise`, `runs/[runId]` 라우트만 있고 export 라우트가 없다. `grep -rn "previz-runtime" apps/web`은 `PrevizCanvas`(react 렌더)와 `timeline`/`evaluate`만 사용함을 보여주며, `capture/` 서브모듈은 어디서도 import되지 않는다. 즉 **인코더는 패키지로서 완성돼 있으나 스튜디오 UI에 export 버튼/진행률/다운로드 링크가 전혀 배선돼 있지 않다.**
- AC1("Chrome·Safari에서 재생 가능한 MP4다")은 이 저장소에 Playwright 등 e2e/실브라우저 테스트가 전무하여 검증불가로 판정. 실제로 필요한 것: 헤드리스가 아닌 실 Chrome/Safari(또는 최소 헤드리스 Chromium이라도 `document.hidden`이 아닌 상태)에서 생성된 mp4 Blob을 `<video>`에 로드해 재생 가능 여부를 확인하는 테스트, 그리고 애초에 그 Blob을 만들어낼 앱 통합.

## 갭

우선순위는 릴리즈 조건(F-PS-005~008의 P0 인수 조건)에 대한 위협도 기준.

1. **F-PS-008 — export UI가 앱에 전혀 배선되지 않음 (미충족에 가까운 부분)**: 인코더(`packages/previz-runtime/src/capture`)는 완성·테스트되어 있지만 `apps/web`에 export 버튼, 진행률 표시, 다운로드 URL 제공 흐름이 없다. `apps/web/app/api/studio/[projectId]/`에 export 라우트 자체가 없다. 사용자가 실제로 guide video를 받을 방법이 현재 스튜디오 화면에 없다는 뜻이며, F-PS-008 전체의 "정상 동작"(요청→캡처→저장→다운로드 URL)이 앱 레벨에서는 시작조차 안 된다.
2. **F-PS-005 AC3 — patch 성공률을 측정할 방법이 아예 없음 (미충족)**: `revision_requested`/`revision_succeeded`/`revision_failed` 류 이벤트가 코드베이스 어디에도 없다. F-PS-011(Core Product Analytics)이 아직 구현 전이라는 점을 감안해도, F-PS-005 자체의 인수 조건이 "측정할 수 있다"인 이상 이벤트 발행 없이는 충족 불가능. reasonCode/operatorMessage 분리는 좋은 기초지만 로그 발행·집계 파이프라인은 여전히 없다.
3. **F-PS-008 AC1 — Chrome/Safari 실재생 검증 불가 (검증불가)**: 저장소에 Playwright 등 실브라우저/e2e 테스트가 전혀 없다. mp4 컨테이너 선택(`avc1.640028`, 1080x1920, 24fps)은 이론상 타당해 보이지만, 실제 Chrome/Safari `<video>` 태그로 재생 가능함을 확인하는 테스트가 없어 이 환경(그리고 현재 이 저장소)에서는 판단 불가. 앞선 갭(#1)이 먼저 해결되지 않으면 애초에 재생할 mp4를 앱에서 만들어낼 방법도 없다.
4. **F-PS-005 AC1 — blocking 계열 op의 세만틱 회귀 테스트 부재 (부분)**: `move_actor`/`nudge_actor`/`face_actor`는 `packages/agent/tests/patch-schema.test.ts`에서 스키마 파싱만 검증되고, 실제 위치·회전 계산(예: `nudge_actor`의 forward/right 벡터, `face_actor`의 `forwardToYaw`)을 assert하는 semantic 테스트가 `packages/scene-graph/tests/patch.test.ts`에 없다. camera/timing 대비 커버리지 격차가 뚜렷하다.
5. **F-PS-002 대표 프롬프트 harness(`tests-model/representative-prompts.test.ts`)는 `ANTHROPIC_API_KEY` 없으면 전체 스킵 (검증불가)**: F-PS-005 직접 대상은 아니지만, F-PS-005의 회귀 안정성 주장을 뒷받침하는 동일 패턴의 harness가 revise_scene에는 아예 없다는 점(#4와 연결)과 함께, "모델 층" 검증 전반이 이 환경(API 키 없음)에서는 실행 불가능함을 재확인한다.
6. **F-PS-007 스토리지 테스트는 로컬 Supabase Docker 스택 필요 (판정은 정적 리딩 기반)**: `packages/storage/tests/versions.test.ts`의 assertion 품질 자체는 높지만, 이 감사에서 `supabase start` 스택을 기동해 실제로 초록 출력을 확인하지는 않았다. AGENTS.md의 "통과했다고 말하지 않는다 — 실행한 출력으로 보인다" 규율 기준으로는, 이 네 기능에 대한 최종 그린 확인은 로컬 스택 기동 후 `pnpm test` 실행으로 별도로 이뤄져야 한다.
