"use server"

import { redirect } from "next/navigation"
import { start } from "workflow/api"
import { createProjectStoreFromEnv } from "@previz/storage"

import { EMPTY_INPUT_EXAMPLE } from "@/lib/example-prompts"
import { requireSessionId } from "@/lib/session"
import { generateSceneWorkflow } from "@/lib/studio/scene-workflow"
import type { ComposeActionState } from "@/lib/compose-state"

const MIN_PROMPT_LENGTH = 1
const MAX_TITLE_LENGTH = 60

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
 * not here.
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
  const store = createProjectStoreFromEnv()

  const created = await store.createProject({
    ownerSessionId,
    title: deriveTitle(prompt),
    sourcePrompt: prompt,
  })
  if (!created.ok) {
    return GENERIC_STORAGE_ERROR
  }
  const project = created.value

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

  redirect(`/studio/${project.id}?runId=${run.runId}`)
}
