"use server"

import { redirect } from "next/navigation"
import { start } from "workflow/api"
import { createProjectStoreFromEnv } from "@previz/storage"

import { EMPTY_INPUT_EXAMPLE } from "@/lib/example-prompts"
import { requireSessionId } from "@/lib/session"
import { generateSceneWorkflow } from "@/lib/studio/scene-workflow"
import { trackEvent } from "@/lib/analytics/track"
import type { ComposeActionState } from "@/lib/compose-state"

const MIN_PROMPT_LENGTH = 1
const MAX_TITLE_LENGTH = 60

/**
 * `compose_submitted.properties.duration_s`/`mood_provided` (F-PS-011)
 * assume a Compose form with dedicated duration/mood inputs — this one
 * (`components/compose/compose-panel.tsx`) is a single free-text prompt;
 * place/characters/action/mood/duration all live in that one paragraph
 * (F-PS-001's own 적용 범위: "장면 프롬프트, 분위기, 5~15초 길이" — never
 * split into separate fields). Parsing natural-language text for a hidden
 * duration/mood signal would be fragile and sits awkwardly next to F-PS-011's
 * "프롬프트 원문 대신 길이·범위·reason code 중심" data rule, so this reports
 * the schema's own documented MVP default (F-PS-001 입력값 및 검증: "duration:
 * 5~15초, 기본 8초") for every submission rather than a value read off the
 * prompt. Flagged in the implementation report as a UI/analytics-schema
 * mismatch, not fixed here (packages/analytics is out of scope for this
 * task).
 */
const COMPOSE_DEFAULT_DURATION_S = 8

/** Uses the prompt's first line/sentence as a project title — good enough for F-PS-010's project list until there's a dedicated "name your project" input, which is out of this milestone's scope. */
function deriveTitle(prompt: string): string {
  const firstLine = prompt.split(/\r?\n/)[0]?.trim() ?? prompt
  const firstSentence = firstLine.split(/(?<=[.!?。])\s/)[0] ?? firstLine
  const title = firstSentence.length > 0 ? firstSentence : prompt
  return title.length > MAX_TITLE_LENGTH ? `${title.slice(0, MAX_TITLE_LENGTH - 1)}…` : title
}

const GENERIC_STORAGE_ERROR: ComposeActionState = {
  status: "error",
  message: "프로젝트를 만드는 데 실패했어요. 잠시 후 다시 시도해 주세요.",
}

type CreateOutcome =
  | { kind: "created"; projectId: string; runId: string | null }
  | { kind: "failed" }

/**
 * G-9a · server-side duplicate-submission guard (US-PS-001 "중복 제출
 * 방지"), backstopping the client-side `isPending` guard in
 * `compose-panel.tsx` — that guard closes the common case (a second
 * ⌘/Ctrl+Enter or click while the button is visibly disabled), but it
 * can't close every race (e.g. two events firing in the same tick before
 * React re-renders `disabled`, or two server instances behind a load
 * balancer racing on the same session's request).
 *
 * The actual guarantee — at most one `projects` row for a given
 * `(ownerSessionId, sourcePrompt)` pair, no matter which process(es)
 * handle the concurrent calls — now lives in `@previz/storage`:
 * `ProjectStore.createProject` is idempotent within a bounded dedupe
 * window enforced by a unique constraint in Postgres (see
 * `packages/storage/src/project-store.ts`'s file header and
 * `supabase/migrations/20260808020202_add_project_idempotency_key.sql`).
 * That is a real, cross-instance lock; this in-memory map is not needed
 * for correctness anymore.
 *
 * It's kept anyway, demoted to a same-process **fast path**: while a given
 * pair's project creation is still in flight on *this* server instance, a
 * second call for the exact same pair piggy-backs on the same in-flight
 * `Promise` instead of making its own round trip to the DB. Two benefits
 * over always going through the store: (1) it avoids the DB-level guard's
 * insert+claim-conflict+compensating-delete dance for the common case
 * (same-process races are the overwhelming majority in practice), and (2)
 * more importantly, it's the only way a second caller can get the *same*
 * `runId` as the first — the DB-level guard only has the project row to
 * hand back, not the workflow run that's already in flight, so a call that
 * misses this fast path and gets `status: "duplicate"` from the store
 * redirects into Studio without a `runId` (see `createProjectAndStartWorkflow`
 * below) rather than starting a second workflow run for the same project.
 * The entry is removed as soon as the work settles (success or failure),
 * so it never blocks a legitimate later resubmission of the same prompt,
 * and — like the DB-level guard underneath it — it does not dedupe two
 * different prompts, or two different sessions submitting the same prompt.
 */
const inFlightCreations = new Map<string, Promise<CreateOutcome>>()

function dedupeKey(ownerSessionId: string, prompt: string): string {
  // U+0000 as the separator: neither a session id nor a prompt can contain
  // it, so two different (session, prompt) pairs can never collide into one
  // key. Written as an escape rather than a literal NUL byte, because a raw
  // NUL in the source makes git and `file` classify this module as binary,
  // which breaks diffs and review.
  return `${ownerSessionId}\u0000${prompt}`
}

async function createProjectAndStartWorkflow(
  ownerSessionId: string,
  prompt: string
): Promise<CreateOutcome> {
  const store = createProjectStoreFromEnv()

  const created = await store.createProject({
    ownerSessionId,
    title: deriveTitle(prompt),
    sourcePrompt: prompt,
  })
  if (!created.ok) {
    return { kind: "failed" }
  }
  const { project, status } = created.value

  if (status === "duplicate") {
    // The DB-level idempotency guard (see `inFlightCreations`'s doc
    // comment above) found this exact (ownerSessionId, prompt) already
    // became a project within the dedupe window — the in-process fast
    // path above didn't catch it, so this is a cross-instance race. Do
    // NOT start a second workflow run for it: redirect straight into the
    // existing project with no `runId`. `/studio/[projectId]` treats
    // `runId` as optional (`initialRunId`) and falls back to loading the
    // project's already-stored scene state, which is exactly what should
    // happen here — the *other* request's run is the one already driving
    // this project's generation.
    return { kind: "created", projectId: project.id, runId: null }
  }

  const run = await start(generateSceneWorkflow, [
    {
      projectId: project.id,
      ownerSessionId,
      prompt,
      graphId: crypto.randomUUID(),
      versionId: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    },
  ])

  return { kind: "created", projectId: project.id, runId: run.runId }
}

/**
 * Home / Compose submit handler (F-PS-001 / US-PS-001).
 *
 * v0.1 scope (docs/architecture/00-decisions.md D-01, D-08): this
 * validates the raw prompt server-side, creates the project scoped to the
 * anonymous `ps_sid` session (D-01), kicks off `plan_scene` as a durable
 * workflow run (fire-and-forget — `start()` returns immediately), and
 * routes into Studio with that run's id so it can attach to the
 * already-in-flight generation instead of starting a second one. Scope
 * limits (9:16 / 5~15s / shots<=3 / actors<=2) are enforced by the
 * Scene Planning Agent & Validator (`@previz/agent`/`@previz/scene-graph`),
 * not here. See `inFlightCreations` above for the duplicate-submission
 * guard (G-9a) wrapping the creation step below.
 */
export async function createProjectFromPrompt(
  _prevState: ComposeActionState,
  formData: FormData
): Promise<ComposeActionState> {
  const raw = formData.get("prompt")
  const prompt = typeof raw === "string" ? raw.trim() : ""

  if (prompt.length < MIN_PROMPT_LENGTH) {
    return {
      status: "error",
      message:
        "장면 설명을 입력해 주세요. 장소·인물·행동·분위기를 한두 문장으로 적으면 충분해요.",
      example: EMPTY_INPUT_EXAMPLE,
    }
  }

  const ownerSessionId = await requireSessionId()
  const key = dedupeKey(ownerSessionId, prompt)

  let outcome = inFlightCreations.get(key)
  if (!outcome) {
    outcome = createProjectAndStartWorkflow(ownerSessionId, prompt).finally(() => {
      inFlightCreations.delete(key)
    })
    inFlightCreations.set(key, outcome)
  }

  const result = await outcome
  if (result.kind === "failed") {
    return GENERIC_STORAGE_ERROR
  }

  await trackEvent({
    name: "compose_submitted",
    ps_sid: ownerSessionId,
    project_id: result.projectId,
    properties: {
      prompt_length: prompt.length,
      duration_s: COMPOSE_DEFAULT_DURATION_S,
      mood_provided: false,
    },
  }).catch(() => {})

  redirect(
    result.runId
      ? `/studio/${result.projectId}?runId=${result.runId}`
      : `/studio/${result.projectId}`
  )
}
