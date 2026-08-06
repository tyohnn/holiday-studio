/**
 * The durable Scene Planning / Revision workflow (`docs/architecture/04-agent.md`
 * §5's "`apps/web`이 해야 하는 배선"). This is the only place in `apps/web`
 * that imports `getWritable` and carries `"use workflow"` / `"use step"` —
 * everything else (routes, Server Actions, components) calls the two
 * exported functions below and never touches the Workflow SDK directly.
 *
 * Deviation from §5's literal wording, and why: §5 says this route "builds
 * a `WorkflowAgent` ... with `tools: { plan_scene, revise_scene }`". That
 * would mean importing `WorkflowAgent` from `@ai-sdk/workflow` directly in
 * `apps/web` and driving a second, outer tool-calling loop on top of it.
 * But `@ai-sdk/workflow` is *not* a declared dependency of `apps/web`'s
 * `package.json` (only `@previz/agent` depends on it) — pnpm's strict
 * `node_modules` linking means `apps/web` cannot resolve
 * `@ai-sdk/workflow` at all (verified: `node -e
 * "require.resolve('@ai-sdk/workflow/package.json')"` from `apps/web`
 * throws `Cannot find module`). The task's own hard-constraint list
 * confirms this reading — "`@ai-sdk/workflow` via the agent package" — so
 * "builds a WorkflowAgent" is read here as *uses the WorkflowAgent that
 * `@previz/agent`'s `planScene`/`reviseScene` already build internally*,
 * by calling those two pipeline functions directly with a `writable`
 * obtained from `getWritable()`, rather than constructing a redundant
 * outer agent apps/web has no way to import. There is also no meta-level
 * decision `plan_scene` vs. `revise_scene` needs an LLM to make — the
 * caller already knows which one it wants (first generation vs. an
 * existing project's revision, see the two routes in
 * `app/api/studio/[projectId]/*`), so a second tool-calling agent would
 * add a step, not remove one.
 *
 * `@previz/agent` deliberately does not call storage itself (04-agent.md
 * §5 #4) — persistence happens here, inside the same `"use step"` function
 * that calls the agent pipeline, so a successful generation/revision and
 * its version row are durable together.
 */

import { getWritable } from "workflow"
import { planScene, reviseScene } from "@previz/agent"
import {
  createVersion,
  type ClampReport,
  type ReasonCode,
  type SceneGraph,
  type Version,
  type VersionOrigin,
} from "@previz/scene-graph"
import { createProjectStoreFromEnv } from "@previz/storage"

/** Extends `@previz/scene-graph`'s `ReasonCode` with failures that only make sense at this layer (never returned by `@previz/agent`). */
export type AppReasonCode = ReasonCode | "storage_error"

export type SceneWorkflowResult =
  | {
      ok: true
      version: Version
      /** Whether `plan_scene`'s one repair pass (04-agent.md §3) fired. Revisions never repair (revise-scene.ts's file header), so this is always `false` there. */
      repaired: boolean
      clampReports: ClampReport[]
    }
  | {
      ok: false
      reasonCode: AppReasonCode
      /** Korean, user-facing (never the raw operator detail — F-PS-002 인수 조건). */
      userMessage: string
      /** Operator-facing detail for logs — never rendered in the UI. */
      operatorMessage: string
    }

const STORAGE_FAIL_USER_MESSAGE =
  "장면을 저장하는 데 실패했어요. 잠시 후 다시 시도해 주세요."

export type GenerateSceneWorkflowInput = {
  projectId: string
  ownerSessionId: string
  prompt: string
  /** `materialize()`'s `id` param — caller-supplied per its purity contract (04-agent.md §1). */
  graphId: string
  /** The `Version.id` this generation will produce if it succeeds. */
  versionId: string
  /** ISO 8601, caller-supplied for the same purity reason. */
  createdAt: string
}

export async function generateSceneWorkflow(
  input: GenerateSceneWorkflowInput
): Promise<SceneWorkflowResult> {
  "use workflow"
  return runGenerateSceneStep(input)
}

async function runGenerateSceneStep(
  input: GenerateSceneWorkflowInput
): Promise<SceneWorkflowResult> {
  "use step"

  // getWritable()/writable wiring per 04-agent.md §5: obtained here (inside
  // the step the Workflow DevKit plugin compiles) and forwarded into
  // planScene() exactly as PlanSceneInput.writable documents. Nothing in
  // this milestone reads the resulting run.readable for live token
  // streaming (see the Agent Chat panel's header for what it shows
  // instead, and the implementation report for why) — the wiring is real
  // and load-bearing for future streaming UI, just not consumed yet.
  const writable = getWritable()

  const result = await planScene({ prompt: input.prompt, graphId: input.graphId, writable })
  if (!result.ok) {
    return {
      ok: false,
      reasonCode: result.reasonCode,
      userMessage: result.userMessage,
      operatorMessage: result.operatorMessage,
    }
  }

  return persistVersion({
    projectId: input.projectId,
    ownerSessionId: input.ownerSessionId,
    versionId: input.versionId,
    createdAt: input.createdAt,
    graph: result.graph,
    origin: { kind: "generate", prompt: input.prompt },
    clampReports: result.clampReports,
    repaired: result.repaired,
  })
}

export type ReviseSceneWorkflowInput = {
  projectId: string
  ownerSessionId: string
  graph: SceneGraph
  utterance: string
  versionId: string
  createdAt: string
}

export async function reviseSceneWorkflow(
  input: ReviseSceneWorkflowInput
): Promise<SceneWorkflowResult> {
  "use workflow"
  return runReviseSceneStep(input)
}

async function runReviseSceneStep(
  input: ReviseSceneWorkflowInput
): Promise<SceneWorkflowResult> {
  "use step"

  const writable = getWritable()

  const result = await reviseScene({ graph: input.graph, utterance: input.utterance, writable })
  if (!result.ok) {
    return {
      ok: false,
      reasonCode: result.reasonCode,
      userMessage: result.userMessage,
      operatorMessage: result.operatorMessage,
    }
  }

  return persistVersion({
    projectId: input.projectId,
    ownerSessionId: input.ownerSessionId,
    versionId: input.versionId,
    createdAt: input.createdAt,
    graph: result.graph,
    origin: { kind: "revise", prompt: input.utterance, ops: result.appliedOps },
    clampReports: result.clampReports,
    repaired: false,
  })
}

async function persistVersion(input: {
  projectId: string
  ownerSessionId: string
  versionId: string
  createdAt: string
  graph: SceneGraph
  origin: VersionOrigin
  clampReports: ClampReport[]
  repaired: boolean
}): Promise<SceneWorkflowResult> {
  const store = createProjectStoreFromEnv()

  const history = await store.listVersions(input.projectId, input.ownerSessionId)
  if (!history.ok) {
    return {
      ok: false,
      reasonCode: "storage_error",
      userMessage: STORAGE_FAIL_USER_MESSAGE,
      operatorMessage: `listVersions failed: ${history.error.kind} — ${history.error.message}`,
    }
  }

  const version = createVersion({
    id: input.versionId,
    projectId: input.projectId,
    history: history.value,
    graph: input.graph,
    origin: input.origin,
    clampReports: input.clampReports,
    createdAt: input.createdAt,
  })

  const appended = await store.appendVersion(input.projectId, input.ownerSessionId, version)
  if (!appended.ok) {
    return {
      ok: false,
      reasonCode: "storage_error",
      userMessage: STORAGE_FAIL_USER_MESSAGE,
      operatorMessage: `appendVersion failed: ${appended.error.kind} — ${appended.error.message}`,
    }
  }

  return {
    ok: true,
    version: appended.value,
    repaired: input.repaired,
    clampReports: input.clampReports,
  }
}
