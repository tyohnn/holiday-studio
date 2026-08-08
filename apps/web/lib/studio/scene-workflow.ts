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
 * (The tool-calling loop §5 was reaching for now exists — but *inside*
 * `@previz/agent`, as `reviseSceneAgentic`'s read_graph/check_framing/
 * apply_ops/decline session. So the reasoning below still holds: `apps/web`
 * calls that pipeline function and never constructs an agent itself.)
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
import { planScene, reviseSceneAgentic } from "@previz/agent"
import {
  createVersion,
  type ClampReport,
  type ReasonCode,
  type SceneGraph,
  type Version,
  type VersionOrigin,
} from "@previz/scene-graph"
import { createProjectStoreFromEnv, type ProjectStore } from "@previz/storage"

import { trackEvent } from "@/lib/analytics/track"
import { classifyRevisionType, countChangedNodes } from "@/lib/studio/revision-analytics"

/**
 * F-PS-010 best-effort project-status write (`docs/audit/00-summary.md`
 * §G-4): moves `projects.status` to `ready` after a successful
 * `appendVersion`, or to `failed` on either an agent failure (`plan_scene`/
 * `revise_scene` itself returned `ok: false`) or a storage failure while
 * persisting. "Best-effort" per the task brief: a failure writing the
 * status must never change the `SceneWorkflowResult` this module already
 * decided to return — it's swallowed and logged here, not surfaced to the
 * caller, exactly like `@previz/analytics`'s own `track()` never lets an
 * analytics failure escape into its caller.
 */
async function setProjectStatusBestEffort(
  store: ProjectStore,
  projectId: string,
  ownerSessionId: string,
  status: "ready" | "failed"
): Promise<void> {
  try {
    const result = await store.updateProjectStatus(projectId, ownerSessionId, status)
    if (!result.ok) {
      console.error(
        `[scene-workflow] updateProjectStatus(${status}) failed for project ${projectId}: ${result.error.kind} — ${result.error.message}`
      )
    }
  } catch (error) {
    console.error(
      `[scene-workflow] updateProjectStatus(${status}) threw for project ${projectId}:`,
      error
    )
  }
}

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

  // F-PS-011 `scene_generation_started` — fired once per call to this
  // step, always `attempt: 1`. `planScene` handles its one allowed repair
  // pass (04-agent.md §3) *internally* and only returns once, so this
  // layer has no visibility into an intermediate "attempt 1 failed,
  // retrying as attempt 2" boundary to fire a second "started" event
  // around — only `first_preview_ready`'s `attempt` (derived from the
  // result's `repaired` flag below) can tell which pass actually produced
  // the valid graph.
  await trackEvent({
    name: "scene_generation_started",
    ps_sid: input.ownerSessionId,
    project_id: input.projectId,
    properties: { attempt: 1 },
  }).catch(() => {})

  const result = await planScene({ prompt: input.prompt, graphId: input.graphId, writable })
  if (!result.ok) {
    // No dedicated "generation failed" event exists in F-PS-011's closed
    // 14-event union (only `scene_generation_started`/`first_preview_ready`
    // for the generate path — see `packages/analytics/src/metrics.ts`'s
    // `promptToPreviewSuccessRate`, which infers failure from a `started`
    // with no matching `ready`, not from a separate failure event). The
    // project's `status`, however, does need to move regardless.
    await setProjectStatusBestEffort(
      createProjectStoreFromEnv(),
      input.projectId,
      input.ownerSessionId,
      "failed"
    )
    return {
      ok: false,
      reasonCode: result.reasonCode,
      userMessage: result.userMessage,
      operatorMessage: result.operatorMessage,
    }
  }

  const persisted = await persistVersion({
    projectId: input.projectId,
    ownerSessionId: input.ownerSessionId,
    versionId: input.versionId,
    createdAt: input.createdAt,
    graph: result.graph,
    origin: { kind: "generate", prompt: input.prompt },
    clampReports: result.clampReports,
    repaired: result.repaired,
  })

  if (persisted.ok) {
    await trackEvent({
      name: "first_preview_ready",
      ps_sid: input.ownerSessionId,
      project_id: input.projectId,
      properties: {
        // `input.createdAt` is set by the caller (`app/actions.ts` /
        // `app/api/studio/[projectId]/generate/route.ts`) at the same
        // moment this generation was kicked off — the closest proxy this
        // layer has to "the compose_submitted timestamp" without threading
        // an extra field through both call sites.
        elapsed_ms: Math.max(0, Date.now() - Date.parse(input.createdAt)),
        shot_count: persisted.version.graph.shots.length,
        actor_count: persisted.version.graph.actors.length,
        attempt: result.repaired ? 2 : 1,
      },
    }).catch(() => {})
  }

  return persisted
}

export type ReviseSceneWorkflowInput = {
  projectId: string
  ownerSessionId: string
  graph: SceneGraph
  utterance: string
  versionId: string
  createdAt: string
  /**
   * `scene_versions.seq` this revision is being requested against — the
   * caller (`app/api/studio/[projectId]/revise/route.ts`) already reads
   * this to build `revision_requested`'s own analytics properties, so it's
   * threaded through here rather than re-queried, for
   * `revision_failed.properties.prior_version_seq` (F-PS-011).
   */
  priorVersionSeq: number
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
  const requestedAtMs = Date.parse(input.createdAt)

  // The agentic tool-calling loop, not the single-shot structured-output
  // path. Measured on `deepseek/deepseek-v4-flash-0731` (2026-08-07) across
  // the same fixed scenario set with the same judges: single-shot 4/7 (57%),
  // agentic 7/7 (100%) with zero rejected batches. Every single-shot failure
  // was `structured_output_failed: No object generated: response did not
  // match schema` — including "카메라를 좀 더 가까이", which the loop handles
  // correctly. `F-PS-005`'s gate is >= 80%, so this choice is what meets it.
  //
  // Durability granularity, stated rather than hidden: this whole loop (3-4
  // model round-trips) lives inside ONE `"use step"`. A crash mid-loop
  // replays the step from the beginning, rebuilding the session from
  // `input.graph` — safe, because nothing is persisted until the loop
  // finishes and `persistVersion` runs below, so a replay cannot double-apply
  // ops. The cost of a replay is re-spent tokens, not corrupted state.
  const result = await reviseSceneAgentic({
    graph: input.graph,
    utterance: input.utterance,
    writable,
  })
  if (!result.ok) {
    await trackEvent({
      name: "revision_failed",
      ps_sid: input.ownerSessionId,
      project_id: input.projectId,
      properties: {
        reason_code: result.reasonCode,
        elapsed_ms: Math.max(0, Date.now() - requestedAtMs),
        prior_version_seq: input.priorVersionSeq,
      },
    }).catch(() => {})

    await setProjectStatusBestEffort(
      createProjectStoreFromEnv(),
      input.projectId,
      input.ownerSessionId,
      "failed"
    )

    return {
      ok: false,
      reasonCode: result.reasonCode,
      userMessage: result.userMessage,
      operatorMessage: result.operatorMessage,
    }
  }

  const persisted = await persistVersion({
    projectId: input.projectId,
    ownerSessionId: input.ownerSessionId,
    versionId: input.versionId,
    createdAt: input.createdAt,
    graph: result.graph,
    origin: { kind: "revise", prompt: input.utterance, ops: result.appliedOps },
    clampReports: result.clampReports,
    repaired: false,
  })

  if (persisted.ok) {
    await trackEvent({
      name: "revision_succeeded",
      ps_sid: input.ownerSessionId,
      project_id: input.projectId,
      properties: {
        revision_type: classifyRevisionType(result.appliedOps),
        changed_node_count: countChangedNodes(result.appliedOps),
        elapsed_ms: Math.max(0, Date.now() - requestedAtMs),
        new_version_seq: persisted.version.seq,
      },
    }).catch(() => {})
  } else {
    // SCHEMA GAP (flagged rather than worked around): `persistVersion`'s
    // storage-failure branch already moves `status` to `failed` (see that
    // function), but `revision_failed` is deliberately NOT fired here.
    // This is a storage failure *downstream of a successful* `revise_scene`
    // — `persisted.reasonCode` is `"storage_error"` (`AppReasonCode`,
    // defined above), which is not a member of `RevisionReasonCodeSchema`
    // (`structured_output_failed | validation_failed | unsupported_action |
    // dangling_reference | ambiguous_revision | out_of_scope | timeout |
    // unknown` — `packages/analytics/src/events.ts`). There is no
    // schema-legal `reason_code` to send, so this path is silently absent
    // from `revision_failed`'s counts — a real, reportable undercount of
    // revision failures, not fixable from `apps/web` alone
    // (`RevisionReasonCodeSchema` lives in `packages/analytics`, out of
    // scope for this task).
  }

  return persisted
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
    await setProjectStatusBestEffort(store, input.projectId, input.ownerSessionId, "failed")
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
    await setProjectStatusBestEffort(store, input.projectId, input.ownerSessionId, "failed")
    return {
      ok: false,
      reasonCode: "storage_error",
      userMessage: STORAGE_FAIL_USER_MESSAGE,
      operatorMessage: `appendVersion failed: ${appended.error.kind} — ${appended.error.message}`,
    }
  }

  await setProjectStatusBestEffort(store, input.projectId, input.ownerSessionId, "ready")

  return {
    ok: true,
    version: appended.value,
    repaired: input.repaired,
    clampReports: input.clampReports,
  }
}
