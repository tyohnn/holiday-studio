import type { SceneWorkflowResult } from "@/lib/studio/scene-workflow"

/**
 * The JSON shape both the generate/revise kickoff routes and the shared
 * run-status route (`app/api/studio/[projectId]/runs/[runId]/route.ts`)
 * agree on. Kept in one file so the Agent Chat panel's client-side polling
 * code and the two server routes can't drift on field names.
 */
export type RunStatusResponse =
  | { status: "pending" | "running" }
  | { status: "completed"; result: SceneWorkflowResult }
  /** The workflow run itself threw (distinct from `result.ok === false`, which is a normal, structured agent/storage failure). */
  | { status: "failed" }
  | { status: "cancelled" }

export type StartedRunResponse = { runId: string }
