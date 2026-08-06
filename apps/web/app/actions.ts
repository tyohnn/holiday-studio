"use server"

import { redirect } from "next/navigation"

import { EMPTY_INPUT_EXAMPLE } from "@/lib/example-prompts"
import type { ComposeActionState } from "@/lib/compose-state"

const MIN_PROMPT_LENGTH = 1

/**
 * Home / Compose submit handler.
 *
 * v0.1 scope (see docs/architecture/00-decisions.md D-01, D-08): this only
 * validates the raw prompt server-side and mints a project id, then routes
 * into the Studio shell. Scope limits (9:16 / 5~15s / shots<=3 / actors<=2)
 * are NOT enforced here — they are the Scene Planning Agent & Validator's
 * job once it exists.
 *
 * TODO(F-PS-002): this is the generation hand-off point. Replace the bare
 * `crypto.randomUUID()` below with a call that creates a project via the
 * storage driver (D-06) and kicks off the Scene Planning Agent & Validator
 * (WorkflowAgent) against `prompt`, so Studio's Agent Chat has a stream to
 * attach to as soon as it mounts.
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

  // TODO(F-PS-002): Scene Planning Agent & Validator hand-off — see comment above.
  const projectId = crypto.randomUUID()

  redirect(`/studio/${projectId}`)
}
