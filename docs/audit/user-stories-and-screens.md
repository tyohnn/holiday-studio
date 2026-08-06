# Previz Studio v0.1 — User Story & Screen Audit

> Read-only audit. Sources: Notion "User Story" data source (`collection://8e0346da-c456-822b-b5cf-87251b010500`, all 10 US-PS-001..010 rows), Notion "Pages" data source (`collection://637346da-c456-83a3-8d55-076e2a4bc0a5`, all 4 Previz Studio rows: PG-PS-001..004), Notion "IA" data source (`collection://d73346da-c456-8270-a080-07e0395530ec`, all 11 Previz Studio rows: IA-PS-000/010/020/021/022/023/030/040/051/052/053) — fetched directly from Notion on 2026-08-06/07, not from the `docs/specs/` mirror. Compared against `docs/specs/user-stories.md` and `docs/specs/ia-screens.md` for drift (see **Mirror drift** at the end — none found).
>
> Verification methods used: direct source reading with `file:line` citations; running the actual test suites (`pnpm vitest run` in each package — real pass/fail counts pasted below, not assumed); live interaction with the app via a Next.js dev server and the browser pane (`http://localhost:61036`, routes `/`, `/works`, `/studio/alley-encounter`, `/s/<token>`) for DOM structure, text, states, and responsive layout. Per the task's constraint, the browser pane cannot prove WebGL actually draws (`document.hidden` stays `true`), so any claim needing "watch the 3D render" is marked 검증불가 and reasoned about via the underlying data/logic instead.
>
> Verdict legend: **충족** (met — implemented + asserted by a real passing test, or unambiguous from code + live-verified) · **부분** (partial — implemented but untested, or partially meets the criterion) · **미충족** (not met — absent) · **검증불가** (cannot verify statically).

**Test suites actually run for this audit** (all green):

| Package | Command | Result |
|---|---|---|
| `apps/web` | `pnpm vitest run` | 5 files, **40/40 passed** |
| `packages/scene-graph` | `pnpm vitest run` | 9 files, **92/92 passed** |
| `packages/agent` | `pnpm vitest run` | 4 files, **27/27 passed** |
| `packages/previz-runtime` | `pnpm vitest run` | 14 files, **79/79 passed** |
| `packages/storage` | `pnpm vitest run` (against local Supabase) | 4 files, **35/35 passed** |

All 273 existing tests pass. The gaps below are about **missing** tests/wiring, not failing ones.

---

## Summary table

| ID | 인수 조건 / 요구사항 | 판정 | 근거 (요약) |
|---|---|---|---|
| US-PS-001 §1 | 빈 입력은 생성하지 않고 예시를 제공 | 충족 | `app/actions.ts:46-55` + live-verified in browser; no test for the action itself |
| US-PS-001 §2 | 3샷·2배우·15초 초과 시 의미 보존 축소 | 충족 | `clamp.ts`, `clamp.test.ts` (7), `plan-scene.test.ts:141-175` |
| US-PS-001 §3 | 생성된 scene graph는 validator 통과 | 충족 | `plan-scene.ts` calls `validate()`; `plan-scene.test.ts:73,85` |
| US-PS-001 §4 | 실패 시 재시도/입력 수정 경로 | 부분 | UI exists (`compose-panel.tsx`, `generating-screen.tsx`); no test of the retry path |
| US-PS-002 §1 | 현재 단계가 텍스트+상태 표시 | 부분 | `generating-screen.tsx:9-17` admits labels are fake client-side pacing, not real backend stage telemetry |
| US-PS-002 §2 | 실패 시 사용자 언어 이유 + 재시도 | 충족 | `generating-screen.tsx:93-111`; `scene-workflow.test.ts:113-141` (Korean-only `userMessage`) |
| US-PS-002 §3 | 중복 제출 방지 | 부분 | Client-only guards; no server-side idempotency; untested |
| US-PS-002 §4 | 새로고침 후 완료 프로젝트 재오픈 | 충족 | Server component re-fetches; `scene-source.test.ts` (8/8) |
| US-PS-003 §1 | 최대 3샷 순서·길이대로 재생 | 충족 | `shot-lookup.ts`, `shot-boundaries.test.ts`; `clamp.ts` caps at 3, `clamp.test.ts:79` |
| US-PS-003 §2 | 현재 샷·전체 시간 표시 | 충족 | `shot-timeline.tsx:58-67`; live-verified (`샷 1/3`, `0:00.0/0:09.0`) |
| US-PS-003 §3 | scrub 위치와 preview 일치 | 충족(로직)/검증불가(시각) | `studio-shell.tsx:113-116`; live-verified clock sync; WebGL frame match unverifiable here |
| US-PS-003 §4 | 배우·소품·카메라 구분 가능 | 충족(코드)/검증불가(시각) | `ActorRig.tsx` colors+label; `PropMesh.tsx` separate; visual result unverifiable here |
| US-PS-003 §5 | runtime 오류 시 프로젝트 보존 | 부분 | `canvas-error-boundary.tsx` + webglcontextlost handler; **no test exercises either** |
| US-PS-004 §1 | 거리/각도/shot type 수정 | 충족 | `patch-schema.ts:34-57`, `camera.ts`; `camera.test.ts` (12), `camera-frustum.test.ts` (12) |
| US-PS-004 §2 | 다른 샷/배우 행동 불변 | 충족 | `patch.test.ts:12`; `revise-scene.test.ts:55` |
| US-PS-004 §3 | 모호한 요청은 해석을 알려줌 | 부분 | Prompt instructs this; no test drives an actual ambiguous utterance through `reviseScene` |
| US-PS-004 §4 | 미지원 요청엔 대안 제시 | 부분 | `reason-codes.ts` messages tested (`reason-codes.test.ts:37`); classification itself untested |
| US-PS-005 §1 | 좌우 이동/접근/바라보기/제스처 | 충족 | `actions/{walk,lookAt,point,sit,idle}.ts`; 79/79 previz-runtime tests |
| US-PS-005 §2 | 샷/행동 길이 수정 | 충족 | `SetShotDurationOpSchema`; `patch.test.ts` |
| US-PS-005 §3 | 전체 길이 5~15초 보정 | 충족 | `clamp.ts:275-324`; `clamp.test.ts:212,232` |
| US-PS-005 §4 | 시간 충돌 자동 보정/설명 | 충족 | `ClampReport.humanMessage`; rendered in `agent-chat-panel.tsx:185-194` |
| US-PS-005 §5 | 미지원 동작은 vocabulary 제안 | 부분 | Same message-tested/classification-untested split as US-PS-004 §4 |
| US-PS-006 §1 | actor id는 patch 후에도 불변 | 충족 | `patch.ts` header; `patch.test.ts:56`; `revise-scene.test.ts:97` |
| US-PS-006 §2 | 색+라벨로 식별 | 충족 | `ActorLegend.tsx:16-27`; `ActorRig.tsx:172-177`; live-verified (labels "빨간 코트 여자" etc.) |
| US-PS-006 §3 | preview/export 동일 mapping | 충족 | `sidecar.ts:31-50`; `capture-encode.test.ts:156` |
| US-PS-006 §4 | 색각 접근성 보조 표현 | 충족 | Text label is the non-color channel, always co-rendered |
| US-PS-007 §1 | 성공한 생성·수정마다 snapshot | 충족 | `project-store.ts:169-190`; `versions.test.ts:39` |
| US-PS-007 §2 | 현재 버전 명확 표시 | 부분 | Only implied by absence of a restore button; no "현재" badge/`aria-current` |
| US-PS-007 §3 | 복원은 기존 이력 비삭제 | 충족 | `project-store.ts:220-249`; `versions.test.ts:267` |
| US-PS-007 §4 | 저장 실패 시 현재 버전 무손상 | 충족 | `project-store.ts:156-165`; `versions.test.ts:79` |
| US-PS-008 §1 | 현재 선택 버전 export | 부분→미충족(제품) | Library reads any `SceneGraph`; **zero caller in `apps/web`** |
| US-PS-008 §2 | 9:16·5~15초·일정 fps | 충족(라이브러리) | `capture/constants.ts:9-17`; `schema.ts:108` |
| US-PS-008 §3 | 진행·성공·실패 상태 표시 | 부분→미충족(제품) | Library primitives tested; **no UI surfaces any of it** |
| US-PS-008 §4 | 실패 후 무손상 재시도 | 부분→미충족(제품) | Read-only capture is safe; **no UI retry path because no UI trigger** |
| US-PS-008 §5 | actor mapping 보존 메타데이터 | 충족 | `sidecar.ts:31-50`; `capture-encode.test.ts` |
| US-PS-009 §1 | 공유 전 project는 private | 부분 | Reasonable by construction (owner-scoped, RLS); no direct test cited |
| US-PS-009 §2 | 방문자는 재생만 가능 | 충족(스토리지)/미충족(제품) | `shares.test.ts:94`; **never called from `apps/web`** |
| US-PS-009 §3 | 제작자는 링크 비활성화 가능 | 충족(스토리지)/미충족(제품) | `project-store.ts:300-343`; `shares.test.ts:159`; **no UI to invoke it** |
| US-PS-009 §4 | 편집 권한·private metadata 비노출 | 충족(스토리지) | `shares.test.ts:112` |
| US-PS-009 §5 | 잘못/폐기 토큰은 안전한 오류 화면 | 충족(우연히) | `s/[token]/page.tsx` hardcoded error for **every** token, valid or not — see gap below |
| US-PS-010 §1 | 최근 수정 순 정렬 | 충족(스토리지)/미충족(제품) | `project-store.ts:118-119`; `projects.test.ts:88-112`; **`listProjects` never called in `apps/web`** |
| US-PS-010 §2 | draft/ready/export failed 구분 | 미충족 | `ProjectStatusSchema` exists; **nothing ever transitions status past `"draft"`**; UI doesn't render it |
| US-PS-010 §3 | 최신 성공 버전 로드 | 충족 | Same evidence as US-PS-002 §4 |
| US-PS-010 §4 | 삭제 전 확인 + 본인 프로젝트만 접근 | 미충족(삭제) / 충족(접근 제한) | No `deleteProject` exists anywhere; ownership scoping (`requireOwnedProject`) is tested |
| US-PS-010 §5 | 빈 상태 새 장면 CTA | 충족 | `works/page.tsx:28-43`; live-verified |
| PG-PS-001 | Hero textarea / 예시 칩 / constraints strip / CTA | 충족 | Live-verified in browser: textarea, 4 example chips, `9:16·5~15초·샷≤3·배우≤2`, "생성하기" |
| PG-PS-001 상태 | 기본/로딩/오류 | 부분 | 로딩 has no cancel affordance; 오류 충족; 빈 상태 N/A per spec |
| PG-PS-002 | Preview/Chat/Timeline 3-pane; Export/Share/History actions | 부분→미충족(Actions) | Preview+Chat+Timeline all present and live-verified; **no Export/Share UI at all**; History folded into Chat |
| PG-PS-002 상태 | 기본/로딩/빈/오류 | 부분 | No dedicated "빈 상태" component; failure UI lives inside `GeneratingScreen` with retry-only (no "Compose로" link) |
| PG-PS-003 | 새 장면 버튼 / 프로젝트 카드 리스트 / 상태들 | 미충족(리스트) | Header CTA + empty state only; **never renders any project card, ever** — live-verified |
| PG-PS-004 | 9:16 재생기 + 최소 메타 / 오류 | 미충족(플레이어)/충족(오류) | Route is **permanently** the error state; player never renders regardless of token validity — live-verified |
| IA-PS-051/052/053 | Export/Share/Version History 모달 | 미충족 | Zero `Dialog` usage anywhere in `apps/web`; none of the three modals exist as components |

---

## US-PS-001 — 텍스트로 첫 previz 만들기

> 창작자로서, 3D 툴을 배우지 않고 아이디어를 확인하기 위해 장면을 한 문단으로 설명해 첫 previz를 만들고 싶다.

1. **빈 입력은 생성하지 않고 예시를 제공한다 — 충족.** `apps/web/app/actions.ts:46-55` rejects `prompt.trim().length < 1` and returns `{status:"error", example: EMPTY_INPUT_EXAMPLE}` without creating a project. `compose-panel.tsx:69-86` renders the message plus a clickable "이 예시 써보기" chip. **Live-verified**: submitting the empty form at `http://localhost:61036/` produced the message "장면 설명을 입력해 주세요. 장소·인물·행동·분위기를 한두 문장으로 적으면 충분해요." with an "이 예시 써보기" affordance, no navigation occurred, no project was created. No automated test covers `createProjectFromPrompt`'s empty branch directly (no `actions.test.ts` in `apps/web/tests/`), but the live behavior plus code both confirm it.
2. **3샷·2배우·15초를 넘는 요청은 의미를 보존하며 축소한다 — 충족.** `packages/scene-graph/src/clamp.ts` implements shot-merge / actor-drop / prop-drop / duration-scale with dangling-reference repointing. `packages/scene-graph/tests/clamp.test.ts` (part of the 92 passing) and `packages/agent/tests/plan-scene.test.ts:141-175` ("D-08 / P-09 · 상한 초과는 clamp()가 축소하고 ClampReport로 설명한다") assert actors clamped to 2, duration ≤15s, non-empty `ClampReport.humanMessage`.
3. **생성된 scene graph는 validator를 통과한다 — 충족.** `packages/agent/src/plan-scene.ts` runs `clamp()` then `validate()` internally; `plan-scene.test.ts:73,85` assert `validate(result.graph).valid === true` for both first-pass and repaired drafts.
4. **실패 시 재시도 또는 입력 수정 경로가 있다 — 부분.** Compose-stage failure re-renders the form with the error + example refill (still editable, resubmittable). Generation-stage failure (`generating-screen.tsx:83-112`) shows a "다시 시도" button. Both paths are unambiguous in code but no component/integration test exercises either retry path — only the underlying `reasonCode`/`userMessage` data is tested (`scene-workflow.test.ts`, 6/6 passing).

## US-PS-002 — 장면 생성 진행 상태 확인하기

1. **현재 단계가 텍스트와 상태 표시로 보인다 — 부분, adversarial finding.** `apps/web/components/studio/generating-screen.tsx:9-17` contains an explicit admission: *"The rotating labels below are client-side UI pacing, not literal `parsing`/`validating`/`repairing` telemetry from the backend — `@previz/agent`'s `planScene()` is a single atomic async call with no progress callback, so this app has no real mid-flight substep signal to render."* `PACING_LABELS` (lines 26-31, four Korean strings) rotate every 2600ms via `setInterval`, decoupled from actual backend progress. Only the terminal outcome (ready/failed) is real. This does not satisfy the spirit of "현재 단계가 보인다" (current *stage*) — it's a spinner with rotating flavor text, not stage telemetry, even though it is honestly labeled in the code comment as exactly that.
2. **실패 시 사용자 언어의 이유와 재시도 행동을 제공한다 — 충족.** `generating-screen.tsx:93-111` sources `failureMessage` from `status.result.userMessage`, with a "다시 시도" button. `apps/web/tests/scene-workflow.test.ts:113-141` ("F-PS-007 인수 조건 · 저장 실패가 현재 성공 버전을 손상시키지 않는다 — ... `userMessage`는 한국어 문구만 보인다") passed, confirming user-facing messages are always Korean.
3. **중복 제출을 방지한다 — 부분.** Client-only guards: `compose-panel.tsx:108` disables submit while pending; `generating-screen.tsx:49,56-66` uses a `startedRef` to guard the auto-kickoff effect against double-firing (e.g. React Strict Mode). `apps/web/app/api/studio/[projectId]/generate/route.ts` has **no server-side idempotency** — every POST unconditionally starts a new workflow run. Untested.
4. **새로고침 후 완료된 프로젝트를 다시 열 수 있다 — 충족.** `apps/web/app/studio/[projectId]/page.tsx` is a server component that calls `loadSceneSource()` fresh on every request (no client cache). `apps/web/tests/scene-source.test.ts` (8/8 passing), specifically "F-PS-007 · a project with versions resolves to the latest (highest seq) version's graph, with full history attached."

## US-PS-003 — 3D previz 재생하고 샷 탐색하기

1. **최대 3개 샷이 순서와 길이에 맞게 재생된다 — 충족.** `packages/previz-runtime/src/shot-lookup.ts:44` (`shotIndexAtTime`) is the single source of truth shared by the evaluator and the UI. `packages/previz-runtime/tests/shot-boundaries.test.ts` asserts boundary correctness against real fixtures; `packages/scene-graph/src/clamp.ts` (`MAX_SHOTS`) caps at 3, asserted by `clamp.test.ts:79` ("shots: merges the trailing shots down to 3").
2. **현재 샷과 전체 시간이 표시된다 — 충족.** `apps/web/components/studio/shot-timeline.tsx:58-67` renders `샷 {n}/{total}` and `formatTimecode(t)/formatTimecode(totalDurationSec)`. **Live-verified**: `http://localhost:61036/studio/alley-encounter` showed "샷 1 / 3" and "0:00.0 / 0:09.0"; clicking the "샷 2로 이동" button updated the region to "샷 2 / 3 · 0:03.0 / 0:09.0" (verified via `javascript_tool` DOM click + re-read, since synthetic coordinate clicks don't reliably reach React handlers in this pane). No component-render test exists for `shot-timeline.tsx` itself — only the underlying pure `lib/studio/timeline.ts` logic is unit-tested (`apps/web/tests/timeline.test.ts`, 16 tests).
3. **scrub 위치와 preview가 일치한다 — 충족 (로직) / 검증불가 (시각).** `studio-shell.tsx:113-116` pauses then seeks on scrub; a single `t` from `useStudioClock` feeds both `ShotTimeline` and `PreviewCanvasPanel`. Live-verified the clock/label sync above. Whether the WebGL canvas frame itself visually matches is 검증불가 per this environment's `document.hidden` constraint.
4. **배우·소품·카메라가 구분 가능하다 — 충족 (코드) / 검증불가 (시각).** `packages/previz-runtime/src/react/ActorRig.tsx:112,172-177` colors the whole rig by `actor.colorTag.hex` and always renders a billboard text label; `PropMesh.tsx` renders separately from actors. Live-verified the DOM-level actor legend shows both color swatches and text labels ("빨간 코트 여자" / "우산 쓴 남자"). Actual in-canvas visual separation is 검증불가.
5. **runtime 오류 시 편집 가능한 프로젝트는 보존된다 — 부분.** `apps/web/components/studio/canvas-error-boundary.tsx` (a class component) catches render errors without touching `graph`; `preview-canvas-panel.tsx` additionally listens for `webglcontextlost` directly on the canvas element (noting in a comment that context loss doesn't reliably bubble to a React error boundary) and offers retry via remount. Architecturally sound, but **no test file exercises `CanvasErrorBoundary` or the context-loss handler** — no `*.test.tsx` exists for either component in `apps/web`.

## US-PS-004 — 카메라를 자연어로 수정하기

1. **거리, 각도, 기본 shot type 수정을 지원한다 — 충족.** `packages/agent/src/patch-schema.ts:34-57` defines `set_camera_framing` (shot types: wide/medium/close/over_shoulder/low/high), `set_camera_move`, `nudge_camera` (axis in/out/left/right/up/down). Resolved numerically in `packages/scene-graph/src/camera.ts`'s `resolveCamera`. `camera.test.ts` (12 tests) and `camera-frustum.test.ts` (12 tests), part of the 92/92 scene-graph pass.
2. **다른 샷과 배우 행동은 의도치 않게 바뀌지 않는다 — 충족.** `packages/scene-graph/tests/patch.test.ts:12` ("F-PS-005 · 관련 없는 샷·actor가 바뀌지 않는다 — camera-only op") and `packages/agent/tests/revise-scene.test.ts:55` ("R-01 최소성 · 카메라만 고친 patch는 actors/props/beats를 바이트 단위로 그대로 둔다") both pass.
3. **모호한 요청은 적용된 해석을 알려준다 — 부분.** `reason-codes.ts:48` has an `ambiguous_revision` code with a Korean user message; `REVISE_SCENE_SYSTEM_PROMPT` (`prompts.ts:89-92`) instructs the model to pick a concrete interpretation for the caller to explain. **No test drives an actual ambiguous utterance through `reviseScene` and asserts the interpretation is surfaced** — `reason-codes.test.ts` only checks the lookup table's message formatting, not detection. This is inherently model-judgment behavior, hard to assert deterministically without a live LLM call (there is a separate `tests-model/representative-prompts.test.ts` gated behind a model config, not part of the standard suite run above).
4. **지원하지 않는 요청에는 가능한 대안을 제시한다 — 부분.** `reason-codes.ts:46,49` (`unsupported_action`, `out_of_scope`) provide messages; `unsupported_action`'s message lists the 5 supported actions, tested directly in `reason-codes.test.ts:37` ("01-scene-graph §6 · unsupported_action explains the 5 supported actions to the user", passing). But no test shows `reviseScene` actually classifying a real unsupported utterance into these codes — only the message-formatting layer is tested.

## US-PS-005 — 배우 동선과 타이밍을 자연어로 수정하기

1. **왼쪽·오른쪽 이동, 접근, 바라보기, 기본 제스처를 지원한다 — 충족.** `packages/previz-runtime/src/actions/{walk,lookAt,point,sit,idle}.ts` implement the 5-action vocabulary; `move_actor`/`nudge_actor`/`face_actor` ops exist in `patch-schema.ts:59-76`. All 79 previz-runtime tests pass, including `beat-timing.test.ts` for action handoffs.
2. **샷 또는 행동 길이를 수정할 수 있다 — 충족.** `SetShotDurationOpSchema` (`patch-schema.ts:89`), exercised by `patch.test.ts`.
3. **전체 길이는 5~15초로 보정된다 — 충족.** `packages/scene-graph/src/clamp.ts:275-324` (`clampDuration`), directly tested: `clamp.test.ts:212` (20s→15s) and `:232` (3s→5s), both pass; also asserted end-to-end in `revise-scene.test.ts:115` ("clamp 발생 시 ClampReport를 그대로 전달한다").
4. **시간 충돌은 자동 보정하거나 설명한다 — 충족.** `ClampReport.humanMessage` is generated for every clamp rule (`clamp.ts:136,206,264,318-321`) and surfaced verbatim in `agent-chat-panel.tsx:185-194`, whose header comment explicitly cites `04-agent.md §4`'s release-gate rule that a silent reduction is a FAIL.
5. **지원하지 않는 동작은 기본 vocabulary를 제안한다 — 부분.** Same split as US-PS-004 §4: message formatting is tested (`reason-codes.test.ts:37`), the classification step (does the agent correctly detect an unsupported utterance) is not independently tested.

## US-PS-006 — 배우 정체성을 일관되게 구분하기

1. **actor id는 버전 patch 이후에도 불변이다 — 충족.** `patch.ts` (comment at line ~25-26) states no `PatchOp` can touch `actor.id`/`colorTag.key`, structurally enforced (no op schema exposes those fields). `patch.test.ts:56` ("I-11 · applyPatch never touches actor.id, colorTag.key, or meta.sourcePrompt") and `revise-scene.test.ts:97` ("actor.id를 바꾸는 op은 애초에 PatchOp 어휘에 없다") both pass.
2. **색만이 아니라 라벨로도 식별한다 — 충족.** `apps/web/components/studio/actor-legend.tsx:16-27` renders a color swatch, the actor's short label ("A"/"B"), and full name, with an `sr-only` prefix for assistive tech; `ActorRig.tsx:172-177` always renders a billboard text label alongside color in-canvas. **Live-verified**: the alley-encounter fixture's legend rendered "배우 A: 빨간 코트 여자" and "배우 B: 우산 쓴 남자" as accessible text, not just colored dots.
3. **preview와 export가 같은 mapping을 사용한다 — 충족.** `packages/previz-runtime/src/capture/sidecar.ts:31-50` (`buildActorIdentitySidecar`) builds `{id, label, colorHex}` straight from `graph.actors`, the same source `ActorRig` reads. Directly tested: `capture-encode.test.ts:156` ("US-PS-008 · actor identity sidecar mirrors graph.actors' id/label/colorTag.hex exactly (F-PS-006 mapping preserved)"), asserting `result.sidecar.actors` strictly equals the mapped fixture actors.
4. **색각 접근성 보조 표현을 제공한다 — 충족.** The text label is the non-color channel, always co-rendered per §2's evidence; satisfies the literal criterion ("색만이 아니라 라벨로도"), though there is no additional shape/pattern encoding beyond the text label.

## US-PS-007 — 이전 버전으로 되돌리기

1. **성공한 생성·수정마다 snapshot을 남긴다 — 충족.** Every generate/revise resolves to `appendVersion` (`packages/storage/src/project-store.ts:169-190`), inserting an immutable row into `scene_versions`. `packages/storage/tests/versions.test.ts:39` ("F-PS-007 · persists a generate-origin version starting at seq 1") plus append-only enforcement tests (`:122`, `:145` — UPDATE/DELETE on `scene_versions` rejected by a DB trigger) all pass (12/12 in that file, run against local Supabase).
2. **현재 버전을 명확히 표시한다 — 부분.** There is no explicit "현재"/"current" badge. `agent-chat-panel.tsx:130,170` computes `latestVersionId = versions.at(-1)?.id` and only *hides the restore button* on that entry — current-ness is implied by the absence of a control and by list position, not by an `aria-current`, badge, or distinct styling. Grepping the file for "현재" returns nothing.
3. **복원은 기존 이력을 삭제하지 않는다 — 충족.** `restoreVersion` (`project-store.ts:220-249`) only ever inserts via `insertVersion`, never deletes. `versions.test.ts:267` ("F-PS-007 · 복원이 기존 이력을 삭제하지 않는다") passes. Wired end-to-end via `restoreVersionAction` (`apps/web/app/studio/[projectId]/actions.ts:19-43`) and the "이 버전으로" button in Agent Chat.
4. **저장 실패 시 현재 버전을 손상시키지 않는다 — 충족.** `insertVersion` on a seq unique-violation returns a typed `conflict` error without mutating anything (`project-store.ts:156-165`). `versions.test.ts:79` ("F-PS-007 · 저장 실패가 현재 성공 버전을 손상시키지 않는다") passes.

## US-PS-008 — Guide video로 내보내기

Library-level (packages/previz-runtime) criteria are solid and tested; **the user story itself is not met at the product level because there is zero UI entry point.** `grep -rn "previz-runtime/capture\|encodePreviz\|buildActorIdentitySidecar" apps/web` returns **no matches**, and no "Export"/"내보내기"/"MP4"/"가이드 비디오" text exists anywhere in `apps/web`. `packages/previz-runtime/src/capture/index.ts` is deliberately excluded from the package's pure barrel export (`src/index.ts`) and is only reachable via `@previz/previz-runtime/capture`, which nothing in `apps/web` imports.

1. **현재 선택 버전을 export한다 — 부분 (라이브러리만).** `renderFrames`/`encodePreviz` operate on any supplied `SceneGraph` (read-only by design, per `export.ts:1-16` and `capture/index.ts:1-8`), but nothing in `apps/web` ever calls it with "the currently selected version," because nothing calls it at all.
2. **결과는 9:16, 5~15초, 일관된 frame rate다 — 충족 (라이브러리).** `EXPORT_WIDTH=1080`/`EXPORT_HEIGHT=1920`/`EXPORT_FPS_DEFAULT=24` pinned in `capture/constants.ts:9-17`; duration bound enforced at the schema level (`packages/scene-graph/src/schema.ts:108`, `totalDurationSec: z.number().min(5).max(15)`); deterministic frame stepping in `export.ts:21-33`.
3. **진행·성공·실패 상태를 표시한다 — 부분 (라이브러리만).** Capability/error/cancellation modules exist and are tested (`capture-capability.test.ts` 7, `capture-errors.test.ts` 4, `capture-cancellation.test.ts` 5), but **no UI component in `apps/web` surfaces progress, success, or failure** — no progress bar, toast, or export dialog exists anywhere.
4. **실패 후 프로젝트 손상 없이 재시도한다 — 부분 (라이브러리만).** Read-only graph access plus `capture-cancellation.test.ts` confirm a cancelled/failed capture leaves no side effects on the graph. There's no UI retry path because there's no UI trigger at all.
5. **actor mapping을 보존할 수 있는 메타데이터 구조가 있다 — 충족.** `buildActorIdentitySidecar` (`capture/sidecar.ts:31-50`) returns `{graphId, fps, width, height, totalFrames, durationSec, format, codec, actors:[{id,label,colorHex}]}`, covered by `capture-encode.test.ts`.

**Full previz-runtime capture test run**: `capture-capability.test.ts` (7), `capture-frame-schedule.test.ts` (5), `capture-errors.test.ts` (4), `capture-mediarecorder-fallback.test.ts` (4), `export.test.ts` (5), `capture-cancellation.test.ts` (5), `capture-encode.test.ts` (7) — all pass, part of the 79/79 previz-runtime total.

## US-PS-009 — 읽기 전용 링크로 공유하기

Same pattern as US-PS-008: the storage-layer primitives (`createShare`/`revokeShare`/`resolveShare` in `packages/storage/src/project-store.ts`) are fully implemented and tested, but **`apps/web` never calls any of them.** Grepping the whole repo for `resolveShare|createShare|revokeShare` outside `packages/storage` finds exactly two hits, both **comments, not calls**: `apps/web/app/s/[token]/page.tsx:10,16` and `apps/web/app/api/studio/[projectId]/runs/[runId]/route.ts:20`.

1. **공유 전 프로젝트는 private이다 — 부분.** No direct test asserts "private by default," but by construction a project is only reachable via `resolveShare` after `createShare`, and `getProject`/`listProjects` are owner-session-scoped (`project-store.ts:55-72,111-130`) with no permissive RLS policy for anon/authenticated roles. Reasonable inference, not a directly cited test.
2. **링크 방문자는 재생만 가능하다 — 충족 (스토리지) / 미충족 (제품).** `shares.test.ts:94` ("F-PS-009 · 방문자가 로그인 없이 재생한다") passes, but there is no live path for a visitor to ever reach a playable view — see the route finding below.
3. **제작자는 링크를 비활성화할 수 있다 — 충족 (스토리지) / 미충족 (제품).** `revokeShare` (`project-store.ts:300-343`); `shares.test.ts:159` ("F-PS-009 · 소유자: ... 비활성화") and idempotency at `:170` pass; non-owner revoke correctly masked as not-found (`:183`). No UI anywhere calls `revokeShare`.
4. **편집 권한과 private metadata가 노출되지 않는다 — 충족 (스토리지).** `resolveShare` returns only a `PublicProject` + `Version` projection, never `ownerSessionId`/`sourcePrompt`. `shares.test.ts:112` ("F-PS-009 · 방문자는 편집·원본 graph 접근이 불가능하다") passes.
5. **잘못되거나 폐기된 토큰은 안전한 오류 화면을 보인다 — 충족, but by accident.** `apps/web/app/s/[token]/page.tsx` is confirmed still hardcoded: its own comment (lines 8-11, 16) reads *"There is no share resolver wired up yet (F-PS-009 / D-06's `resolveShare`), so every token currently resolves to this state"* — `await params` is explicitly not used for any lookup. **Live-verified**: navigating to `http://localhost:61036/s/nonexistent-token-123` renders "이 링크는 더 이상 유효하지 않아요" — this technically satisfies criterion 5 for *every* token, valid or not, because `resolveShare` is never invoked. This is not a passing test of the acceptance criterion; it's a universal dead end that happens to look like the correct error state. A genuinely valid, unrevoked share token would *also* land on this exact screen today, which is itself the concrete failure of criteria 1-2 (a real read-only viewer never renders, ever).

## US-PS-010 — 프로젝트를 저장하고 다시 열기

1. **최근 수정 순으로 프로젝트를 표시한다 — 충족 (스토리지) / 미충족 (제품).** `project-store.ts:118-119` orders by `.order("updated_at", {ascending:false})`, proven by `projects.test.ts:88-112` ("F-PS-010 · 최근 수정 순으로 목록이 표시된다") against local Supabase (passing). But `listProjects` has **zero call sites in `apps/web`** (confirmed by repo-wide grep) — the UI never surfaces this ordering because it never fetches a list at all.
2. **draft, ready, export failed 상태를 구분한다 — 미충족.** `ProjectStatusSchema = z.enum(["draft","ready","failed"])` exists (`packages/storage/src/rows.ts:33`), but no function in `ProjectStore`'s public interface (`project-store.ts:405-415`) ever transitions status past its creation-time default `"draft"` — no `updateStatus`/`setStatus` exists at all. `works/page.tsx` doesn't render status either way (it never reaches a list-rendering branch — see PG-PS-003 below).
3. **프로젝트를 열면 최신 성공 버전이 로드된다 — 충족.** Same evidence as US-PS-002 §4 / `scene-source.test.ts`.
4. **삭제 전 확인하고 사용자의 프로젝트만 접근한다 — 미충족 (삭제) / 충족 (접근 제한).** Ownership scoping is real and tested: `requireOwnedProject` gates every mutation (`project-store.ts:75-91`); `projects.test.ts:67-75,114-132` ("타 사용자 프로젝트에 접근할 수 없다") pass. **But `deleteProject` does not exist anywhere in `packages/storage/src`** (confirmed by grep) — there is no delete capability to confirm before, in `apps/web` or the storage layer.
5. **빈 상태에 새 장면 만들기 CTA가 있다 — 충족.** `apps/web/app/works/page.tsx:28-43` renders "아직 작품이 없어요" + a "첫 장면 만들기" button linking to `/`. **Live-verified**: `http://localhost:61036/works` renders exactly this, unconditionally.

---

## PG-PS-001 — Home / Compose

- **Hero input (장소·인물·행동·분위기·길이 힌트) — 충족.** Live-verified: textarea placeholder reads "예: 비 오는 골목, 빨간 코트를 입은 여자와 파란 우산을 든 남자가 마주친다. 긴장감. 8초." (`compose-panel.tsx:57`), plus a help line naming the same hint categories.
- **Examples (클릭으로 채움) — 충족.** Live-verified: 4 chips rendered — "비 오는 골목의 마주침", "옥상에서 도시를 내려다보다", "복도에서 다가오는 두 사람", "상자를 가리키다" (`lib/example-prompts.ts:17-38`, `prompt-chip.tsx`, `fillPrompt` in `compose-panel.tsx:30-41`).
- **Constraints (9:16 · 5~15초 · 샷≤3 · 배우≤2) — 충족.** Live-verified: exactly these four items rendered in that order (`constraints-strip.tsx:8-13`).
- **CTA (생성하기 → Studio 이동 + WorkflowAgent 시작) — 충족.** `actions.ts:70-81`: creates project, `start(generateSceneWorkflow, ...)`, then `redirect(/studio/[id]?runId=...)`. Live-verified the submit button and its `type="submit"` wiring; full redirect-and-generate flow not exercised live in this audit (would require a real Supabase write + workflow run) but is asserted by `apps/web/tests/scene-workflow.test.ts` (6/6).
- **상태: 기본 — 충족** (empty + examples, live-verified). **로딩 — 부분**: button shows "생성 준비 중…" and disables (`compose-panel.tsx:108-113`), but the spec's "취소(가능하면)" has **no cancel affordance at all**. **빈 상태 — N/A** per spec itself ("해당 없음"). **오류 — 충족**: live-verified the empty-submit error message + retry-via-example path.

## PG-PS-002 — Studio

- **Preview 영역 (3D/영상 캔버스, play/pause/restart/scrub) — 충족.** Live-verified at `/studio/alley-encounter`: a canvas region, a range-slider scrub control ("재생 위치"), "처음부터 다시 재생" and "재생" buttons, and per-shot jump buttons, all with proper ARIA labels. Clicking "샷 2로 이동" correctly moved the clock and updated the displayed shot/time (verified via DOM event dispatch, since the pane's synthetic coordinate clicks don't reliably reach React handlers).
- **Chat 영역 (Agent Chat, WorkflowAgent 스트림 + 수정 입력) — 충족.** Live-verified: "Agent Chat" heading, empty-state "아직 대화가 없어요", a textarea labeled "에이전트에게 수정 요청하기", and a "보내기" submit button. On the read-only fixture route it correctly shows "데모 씬은 대화·수정을 지원하지 않아요." / "데모 씬은 수정할 수 없어요." and disables the input — matches `agent-chat-panel.tsx`'s `readOnly` branch.
- **Timeline 영역 (Shot Timeline, 최대 3샷 · 길이 표시) — 충족.** Live-verified: "샷 1 / 3", proportionally-widthed shot segments, per-shot duration in each button's `aria-label` ("길이 0:03.0").
- **Actions 영역 (Export / Share / History → 모달로 분기) — 미충족.** `studio-shell.tsx` (161 lines total) renders exactly three sections: Preview Canvas, Shot Timeline, Agent Chat. **There is no "Actions" area, no Export button, and no Share button anywhere in the component tree.** Version History is not a separate modal either — it's folded into Agent Chat as an inline "이 버전으로" restore control per version entry, a deliberate deviation documented in `agent-chat-panel.tsx:6-13`'s header comment ("There is no separate 'version history' pane in the IA ... folding the two here avoids inventing a fourth screen area"). That folding is a reasonable design call for History, but it does not create an Export or Share entry point — those two are simply absent.
- **상태: 기본 (최신 버전 ready) — 충족**, live-verified. **로딩 (에이전트 생성/수정 중) — 충족**: `agent-chat-panel.tsx:198-210` shows a "장면을 수정하고 있어요…" status row; no cancel affordance, matching the spec's "(가능하면)" hedge. **빈 상태 (생성 실패 후 씬 없음) — 부분**: `StudioShell` (`studio-shell.tsx:59-79`) branches only on `not_found` → `ProjectNotFound`, `pending` → `GeneratingScreen`, else → `StudioReady`. There is no dedicated component matching the spec's literal "생성 실패 후 씬 없음" state; failure UI actually lives *inside* `GeneratingScreen` (`generating-screen.tsx:88-112`) with a "다시 시도" button **only** — the spec's second action, "Compose로", has no corresponding link/button anywhere in that failure view. **오류 (revision/export 실패) — 부분**: revision failure is well-covered (`agent-chat-panel.tsx:212-217`, `describeRunFailure`); export failure is moot since export doesn't exist in the UI at all (see US-PS-008).
- No component-level tests exist for `studio-shell.tsx`, `generating-screen.tsx`, or `agent-chat-panel.tsx` — all state-machine claims above are from direct code inspection plus live browser verification, not automated test assertions.

## PG-PS-003 — My Works

`apps/web/app/works/page.tsx` is, in its entirety, a static server component with no data fetch. Its own header comment (lines 6-9) states: *"There is no storage driver wired up yet (D-06), so every visit is necessarily the empty state; the project-card grid and loading skeleton land once a data layer exists."* This comment is **stale** — `packages/storage`'s `listProjects` is fully implemented, tested against a live local Supabase stack, and correctly ordered/scoped (see US-PS-010 §1) — the page was simply never wired to it.

- **Header "새 장면" → Compose — 충족.** Live-verified: button links to `/`.
- **List 영역 (프로젝트 카드: 썸네일/제목/최근 수정) — 미충족.** Live-verified: `/works` renders the empty state unconditionally, with no card grid ever appearing regardless of how many projects a session owns — because `listProjects` is never called.
- **상태: 기본 (프로젝트 목록) — 미충족** (never reachable). **로딩 (스켈레톤) — 미충족** (no async fetch exists to be loading for; no skeleton component present). **빈 상태 (아직 작품 없음 + CTA) — 충족**, live-verified. **오류 (목록 로드 실패 + 재시도) — 미충족** (no fetch means no failure path can exist).

## PG-PS-004 — Share Viewer

`apps/web/app/s/[token]/page.tsx` is, in its entirety, a static error page. `await params` is explicitly not used for a lookup (line 15-17's comment: "no lookup happens yet"). **Live-verified**: `/s/nonexistent-token-123` renders "이 링크는 더 이상 유효하지 않아요" / "링크가 잘못됐거나, 만료됐거나, 제작자가 공유를 중단했을 수 있어요..." / a "Previz Studio 둘러보기" link back to `/` — this is the correct-looking error UI, but it is the **only** thing this route can ever render, for any token, valid or not.

- **Player 영역 (9:16 previz 재생) — 미충족.** No player, no video/canvas element, no scene loading of any kind exists in this route.
- **Meta 영역 (제목·길이) — 미충족.** Nothing renders here either — the route never reaches a "found" branch.
- **주요 인터랙션 1 (링크 오픈 → 재생) — 미충족.** No token, valid or otherwise, ever leads to playback.
- **주요 인터랙션 2 (토큰 폐기 시 접근 불가 안내) — 충족, vacuously.** The single hardcoded state happens to be exactly this message, live-verified.
- **상태: 기본/로딩/빈 상태 — 미충족** (unreachable). **오류 — 충족**, live-verified, but universally so rather than conditionally.

## IA-PS-051 / IA-PS-052 / IA-PS-053 — Export Dialog / Share Dialog / Version History modal

`docs/specs/ia-screens.md` doesn't number these individually, but the Notion IA data source does (fetched directly): IA-PS-051 "Export Dialog" (9:16 무음 MP4 export 확인·진행 모달), IA-PS-052 "Share Dialog" (unlisted 링크 발급·복사·비활성화 모달), IA-PS-053 "Version History" (버전 히스토리·복원 모달) — all three parented under IA-PS-020 (Studio), all state "진행 중".

**All three: 미충족.** `grep -rln "Dialog" apps/web/components apps/web/app` returns **no matches** anywhere in the app. `packages/ui/src/components/dialog.tsx` exists as a shared UI primitive but is never imported by `apps/web`. Studio's actual UI (`studio-shell.tsx`) has no "Actions" area at all (see PG-PS-002 above). Version History specifically exists only as an inline per-entry restore control folded into Agent Chat — functionally covers the "복원" verb of IA-PS-053 (see US-PS-007) but is not a modal and was never meant to be one, per the explicit design-decision comment in `agent-chat-panel.tsx:6-13`. Export Dialog and Share Dialog have no functional substitute anywhere — they are simply missing.

---

## Mirror drift

`docs/specs/user-stories.md` and `docs/specs/ia-screens.md` were compared field-by-field against the live Notion fetch (all 10 user stories, all 4 screen pages, all 11 Previz Studio IA nodes). **No drift found** — titles, priorities, statuses (all "구체화 중" / "진행 중"), acceptance criteria text, scope exclusions, and open questions all match verbatim between the Notion originals and the local mirror as of the 2026-08-06 sync noted in both mirror files' headers.

The drift that *does* exist is inside the codebase itself, not between Notion and its mirror: two page-level source comments claim storage/sharing "isn't wired up yet" (`apps/web/app/works/page.tsx:6-9`, `apps/web/app/s/[token]/page.tsx:8-11`) while `apps/web/lib/studio/scene-source.ts:1-9`'s comment correctly states storage *is* wired up for Studio ("now backed by `@previz/storage` for real projects"). The storage package (`packages/storage`) is fully built and tested for projects/versions/shares; only two of its three consumer surfaces (My Works, Share Viewer) were actually connected — Studio's read path (`loadSceneSource`) was, but Studio's write-side Export/Share UI, My Works' list UI, and Share Viewer's resolve path were not. This is a real implementation gap, documented above per-story, not a spec/mirror discrepancy.

---

## 갭 (사용자 영향순)

1. **공유 링크 기능이 처음부터 끝까지 죽어 있다 (US-PS-009, PG-PS-004, IA-PS-052).** `packages/storage`의 `createShare`/`resolveShare`/`revokeShare`는 전부 구현되고 테스트까지 통과하지만(`shares.test.ts` 11/11), `apps/web` 어디에도 호출부가 없다. Share 버튼도, Share Dialog도 없고, `/s/[token]`은 토큰 값과 무관하게 **항상** "링크가 유효하지 않다"는 오류만 보여준다. 피드백 루프를 닫는다는 US-PS-009의 핵심 가치("상대가 계정이나 설치 없이 previz를 보고 피드백한다")가 제품 차원에서는 전혀 실현되지 않는다.

2. **Export(가이드 비디오 MP4) 기능도 마찬가지로 UI가 전혀 없다 (US-PS-008, IA-PS-051).** `packages/previz-runtime`의 캡처·인코딩·actor 메타데이터 sidecar 로직은 탄탄하고 37개 테스트가 모두 통과하지만, `apps/web`에서 `encodePreviz`/`buildActorIdentitySidecar`를 호출하는 코드가 단 한 곳도 없다. Export 버튼도, 진행률 표시도, 성공/실패 상태도 없다. "후속 생성 영상 단계로 가져가기 위해 MP4를 내보내고 싶다"는 이 스토리의 존재 이유 자체가 아직 사용자에게 열려 있지 않다.

3. **My Works가 저장소와 완전히 끊겨 있다 (US-PS-010, PG-PS-003).** `listProjects`(정렬·소유권 스코프 포함)는 로컬 Supabase에 대해 테스트까지 통과하는 완성된 기능이지만, `/works`는 정적 빈 상태만 무조건 렌더링한다. 프로젝트가 몇 개든 절대 목록에 나타나지 않는다 — 페이지 자체의 주석이 이 사실을 인지하고 있으나("There is no storage driver wired up yet") 이는 이제 사실이 아니며 단순히 배선이 빠진 것이다. 게다가 `deleteProject`는 스토리지 계층에도 아예 존재하지 않고, 프로젝트 상태(draft/ready/export failed) 필드는 정의만 있고 어디서도 갱신되지 않는다.

4. **Studio의 "Actions" 영역(Export/Share/History) 자체가 화면에 없다 (PG-PS-002).** 화면 명세는 이 세 액션을 모달로 명시하지만, `studio-shell.tsx`는 Preview/Timeline/Chat 3개 섹션만 렌더링한다. History는 Agent Chat 안에 인라인 버튼으로 의도적으로 통합되어 있지만(설계 결정으로 문서화됨), Export와 Share는 어디에도 진입점이 없다 — 위 1, 2번 갭의 직접적 원인이다.

5. **생성 진행 상태 표시가 실제 백엔드 단계가 아니라 클라이언트 타이머다 (US-PS-002).** `generating-screen.tsx`는 스스로 "이 라벨은 진짜 parsing/validating/repairing 텔레메트리가 아니라 클라이언트 페이싱"이라고 주석에 밝히고 있다. `planScene()`이 진행 콜백 없는 단일 원자적 호출이라 구조적으로 불가능하다는 정직한 인정이지만, US-PS-002의 "현재 단계를 이해하고 멈춤과 정상 처리를 구분한다"는 가치는 완전히는 충족되지 않는다.

6. **런타임 오류 복구 경로(canvas error boundary, WebGL context loss)가 테스트되지 않았다 (US-PS-003 §5).** 코드는 존재하고 합리적으로 설계되어 있으나, 자동 테스트가 전혀 없어 회귀에 취약하다.

7. **모호/미지원 자연어 수정 요청의 "해석 설명"·"대안 제시" 로직이 메시지 포맷팅만 테스트됐고, 실제 분류(классификация) 동작은 검증되지 않았다 (US-PS-004 §3-4, US-PS-005 §5).** LLM 판단이 개입하는 지점이라 결정론적 단위 테스트로 완전히 커버하기 어렵다는 점은 이해되지만, 현재는 대표 프롬프트 테스트(`tests-model/`)가 표준 스위트에서 제외되어 있어 이 경로의 실제 동작을 검증할 수단이 약하다.

8. **"현재 버전" 표시가 명시적이지 않다 (US-PS-007 §2).** 복원 버튼이 없는 것으로만 "현재"를 암시할 뿐, `aria-current`나 뱃지 같은 명시적 표시가 없다 — 접근성·명확성 모두에서 개선 여지가 있다.
