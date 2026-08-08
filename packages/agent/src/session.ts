/**
 * The scene-editing tool session — the state the agentic revision loop acts
 * on, and the tools that read and mutate it.
 *
 * ## Why the graph is not in the prompt
 *
 * The previous `revise_scene` put `JSON.stringify(graph)` at the top of every
 * prompt. That works, but it makes prompt caching impossible: the cache key
 * is a *prefix* match, and the graph changes on every turn, so the prefix
 * diverges at the very first user token. Every revision paid full price for
 * the system prompt too, even though the system prompt never changes.
 *
 * Moving the graph behind `read_graph` fixes that by construction. The
 * conversation prefix becomes:
 *
 *     [system prompt]  +  [tool definitions]   <- identical on every turn,
 *                                                 for every project, forever
 *     [user utterance]                          <- short, varies
 *     [read_graph tool result: the graph]       <- varies, but *after* the
 *                                                 cacheable prefix
 *
 * This is the same reason a coding agent has a `Read` tool instead of pasting
 * the repository into its system prompt.
 *
 * ## Why a closure and not `toolsContext`
 *
 * `@ai-sdk/workflow` exposes a `toolsContext` channel, but its contract is
 * explicitly "treat the value as immutable inside tools" — a new context is
 * returned from step callbacks rather than mutated in place. The graph here
 * *is* mutable turn-state: `apply_ops` has to leave behind the graph that the
 * next `read_graph`/`check_framing` in the same loop will observe. A session
 * closure models that directly, and keeps the tools free of any SDK-specific
 * state plumbing.
 *
 * ## What the model can and cannot express
 *
 * `apply_ops` takes `PatchOp[]` and nothing else — there is no field a whole
 * `SceneGraph` could fit into, which is the same structural guarantee the
 * single-shot `ReviseSceneOutputSchema` provided (`04-agent.md` §2). One
 * `apply_ops` call is still one atomic batch: it either applies wholly or
 * rolls back wholly. The loop adds the ability to make *another* batch after
 * observing the first, which single-shot output could not do.
 */

import { tool, type Tool } from "ai"
import { z } from "zod"
import {
  applyPatch,
  describeGraphFraming,
  describeShotFraming,
  type ClampReport,
  type PatchOp,
  type ReasonCode,
  type SceneGraph,
} from "@previz/scene-graph"

import { inspectScene, type SceneInspection } from "./observe"
import { PatchOpSchema } from "./patch-schema"

/** The decline reason codes the model may choose (`04-agent.md` §2). */
const DeclineReasonCodeSchema = z.enum([
  "ambiguous_revision",
  "out_of_scope",
  "unsupported_action",
])

export type SessionDecline = {
  reasonCode: Extract<
    ReasonCode,
    "ambiguous_revision" | "out_of_scope" | "unsupported_action"
  >
  userMessage: string
}

export type SessionResult = {
  /** The graph as it stands after every applied batch — the original if none applied. */
  graph: SceneGraph
  /** Every op that was actually applied, in order, across all batches. */
  appliedOps: PatchOp[]
  clampReports: ClampReport[]
  /** Set when the model called `decline`. */
  decline?: SessionDecline
  /** How many `apply_ops` batches actually landed. */
  appliedBatchCount: number
  /** Batches that failed validation and were rolled back — the model saw each failure and could retry. */
  rejectedBatchCount: number
}

export type SceneSessionTools = {
  read_graph: Tool<{ detail?: "summary" | "full" }, ReadGraphOutput>
  check_framing: Tool<{ shotId?: string }, unknown>
  apply_ops: Tool<{ ops: PatchOp[] }, ApplyOpsOutput>
  decline: Tool<SessionDecline, { acknowledged: true }>
}

export type ReadGraphOutput =
  | { detail: "summary"; scene: SceneInspection }
  | { detail: "full"; graph: SceneGraph }

export type ApplyOpsOutput =
  | {
      ok: true
      appliedOpCount: number
      clampReports: ClampReport[]
      /** Post-apply framing of every shot, so the model sees the consequence without a second tool call. */
      framing: ReturnType<typeof describeGraphFraming>
    }
  | { ok: false; reason: ReasonCode; message: string; issues?: unknown }

export type SceneSession = {
  tools: SceneSessionTools
  getResult(): SessionResult
}

/**
 * Builds a fresh tool session over `initialGraph`. One session per user
 * request — the closure state is turn-scoped, never shared.
 */
export function createSceneSession(initialGraph: SceneGraph): SceneSession {
  let graph = initialGraph
  const appliedOps: PatchOp[] = []
  const clampReports: ClampReport[] = []
  let decline: SessionDecline | undefined
  let appliedBatchCount = 0
  let rejectedBatchCount = 0

  const read_graph = tool({
    description:
      "Read the current scene. Call this first — you are not given the scene up front. " +
      'detail="summary" (default) returns actor/prop/shot ids, timing, camera intent per shot, ' +
      "and any manual camera offset; that is enough to target most operations. " +
      'detail="full" returns the complete graph JSON, including beat ids — only needed when you ' +
      "must target an individual beat (set_beat / remove_beat).",
    inputSchema: z.object({
      detail: z.enum(["summary", "full"]).optional(),
    }),
    execute: async ({ detail }): Promise<ReadGraphOutput> => {
      "use step"
      return detail === "full"
        ? { detail: "full", graph }
        : { detail: "summary", scene: inspectScene(graph) }
    },
  })

  const check_framing = tool({
    description:
      "Check whether a shot's camera actually frames its subject, and how much of the frame the " +
      "subject fills (cropped / tight / balanced / small / tiny). Use it after a camera or blocking " +
      "change to confirm the shot is still readable. Omit shotId to check every shot.",
    inputSchema: z.object({ shotId: z.string().min(1).optional() }),
    execute: async ({ shotId }) => {
      "use step"
      return shotId === undefined
        ? describeGraphFraming(graph)
        : describeShotFraming(graph, shotId)
    },
  })

  const apply_ops = tool({
    description:
      "Apply a minimal batch of patch operations to the scene. The batch is atomic: if any operation " +
      "is invalid the whole batch is rolled back and the scene is unchanged. On success you get the " +
      "resulting framing of every shot, so you can tell immediately whether your edit made a shot " +
      "unreadable. On failure you get the reason — fix it and call again. Only ever include " +
      "operations for what the user actually asked to change.",
    inputSchema: z.object({ ops: z.array(PatchOpSchema).min(1) }),
    execute: async ({ ops }): Promise<ApplyOpsOutput> => {
      "use step"
      const result = applyPatch(graph, ops as PatchOp[])
      if (!result.ok) {
        rejectedBatchCount += 1
        return {
          ok: false,
          reason: result.reason,
          message: result.message,
          issues: result.issues,
        }
      }
      graph = result.graph
      appliedOps.push(...(ops as PatchOp[]))
      clampReports.push(...result.clampReports)
      appliedBatchCount += 1
      return {
        ok: true,
        appliedOpCount: ops.length,
        clampReports: result.clampReports,
        framing: describeGraphFraming(graph),
      }
    },
  })

  const declineTool = tool({
    description:
      "Decline the request instead of guessing. Use this when no patch operation can express what " +
      "the user asked for, or when the request gives you nothing in this scene to ground an " +
      "interpretation in. Never invent an unrelated edit just to have an answer.",
    inputSchema: z.object({
      reasonCode: DeclineReasonCodeSchema,
      userMessage: z.string().min(1),
    }),
    execute: async ({ reasonCode, userMessage }) => {
      "use step"
      decline = { reasonCode, userMessage }
      return { acknowledged: true as const }
    },
  })

  return {
    tools: {
      read_graph,
      check_framing,
      apply_ops,
      decline: declineTool,
    } as SceneSessionTools,
    getResult: () => ({
      graph,
      appliedOps: [...appliedOps],
      clampReports: [...clampReports],
      ...(decline ? { decline } : {}),
      appliedBatchCount,
      rejectedBatchCount,
    }),
  }
}
