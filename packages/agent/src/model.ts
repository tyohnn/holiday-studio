/**
 * Model provider module: model selection goes through one place so the model
 * id is configurable by env and no API key is ever hardcoded.
 *
 * Routing goes through the **Vercel AI Gateway**. In `ai@7`, a plain
 * `"provider/model"` string *is* a `LanguageModel`
 * (`LanguageModel = GlobalProviderModelId | LanguageModelV4 | ...` in
 * `ai/dist/index.d.ts`) and the gateway is the SDK's default provider when no
 * provider instance is given — so this module hands back the id string and
 * never constructs a provider. That removes the direct
 * `@ai-sdk/anthropic` + `ANTHROPIC_API_KEY` coupling: failover, per-user
 * attribution, spend tracking and audit logs now come from the gateway, and
 * switching models is a string change.
 *
 * Auth is resolved by `@ai-sdk/gateway`, in this order:
 *   1. `AI_GATEWAY_API_KEY`
 *   2. `VERCEL_OIDC_TOKEN` (written by `vercel env pull`, auto-refreshed on
 *      Vercel deployments)
 * Neither is read here — this file never touches a credential.
 *
 * ## Fenced JSON, and why the default model is wrapped
 *
 * The configured model (`DEFAULT_MODEL_ID`) does not reliably honor the
 * `Output.object({ schema })` JSON response-format constraint: it frequently
 * wraps its structured-output response in a markdown code fence (` ```json
 * … ``` `), and the AI SDK's structured-output parser does a plain
 * `JSON.parse` on the raw text, which throws on the leading fence —
 * surfaced to every caller as `structured_output_failed: No object
 * generated: could not parse the response.` `plan_scene`'s one repair pass
 * (`04-agent.md` §3) only *sometimes* rescues this (a coin flip, not a
 * fix), and `revise_scene` has no repair pass at all.
 *
 * The fix is `extractJsonMiddleware()` (from `ai`), whose documented
 * default transform strips markdown code fences from text content before
 * the structured-output parser ever sees it. It is applied here, once, so
 * every consumer (`plan_scene`, `revise_scene`, `reviseSceneAgentic`) gets
 * it for free through `getDefaultModel()`.
 *
 * `wrapLanguageModel({ model, middleware })` needs a `LanguageModelV4`
 * *instance*, not the bare `"provider/model"` string this module used to
 * hand back — so the id is resolved through the gateway provider
 * (`@ai-sdk/gateway`, pinned to the exact version `ai` itself depends on,
 * so it resolves to the same module instance rather than a duplicate) and
 * wrapped. This only changes the *default* model: any `model` a caller
 * supplies (every pipeline's `model?: LanguageModel` param — tests, and
 * anything `apps/web` injects) passes through `getDefaultModel()` entirely
 * and is used exactly as given, unwrapped.
 */

import type { LanguageModel } from "ai"
import { wrapLanguageModel, extractJsonMiddleware } from "ai"
import { gateway } from "@ai-sdk/gateway"

/** Env var name used to override the model id. */
const MODEL_ID_ENV_VAR = "PREVIZ_AGENT_MODEL_ID"

/**
 * Default model id, in the gateway's `provider/model` form.
 *
 * Verified against the gateway's live model list
 * (`https://ai-gateway.vercel.sh/v1/models`) rather than assumed — the slug
 * set changes, and versioned slugs use dots (`claude-sonnet-4.6`), not
 * hyphens. Overridable per-deployment via `PREVIZ_AGENT_MODEL_ID` without a
 * code change; any id the gateway lists works.
 *
 * **The release gate is model-specific.** `F-PS-002`'s "대표 프롬프트 10개 중
 * 8개 이상" and `F-PS-005`'s 80% revision success rate are measurements *of a
 * given model*, and both pipelines lean entirely on structured output —
 * `plan_scene` must return a `SceneDraft`, `revise_scene` a discriminated
 * union of `PatchOp[]`-or-decline. Changing this id invalidates any previous
 * pass rate. The gateway's entry for this model lists `tool-use` but says
 * nothing about JSON-schema/structured-output support, so the repair loop
 * (§3, exactly one retry) and the `structured_output_failed` reason code are
 * the load-bearing paths here — re-run `pnpm --filter @previz/agent
 * test:model` after any change to this line and record the number.
 */
export const DEFAULT_MODEL_ID = "deepseek/deepseek-v4-flash-0731"

/**
 * Reads `process.env` without depending on `@types/node` (not part of this
 * package's pre-installed dependency set — see the task's hard constraint
 * on not adding dependencies). `globalThis` itself is a standard lib
 * global, so this cast doesn't need node's ambient types; at runtime this
 * package only ever runs under Node (the `workflow`/`@ai-sdk/workflow`
 * runtime requires Node >= 22), so `process.env` is always actually there.
 */
function readProcessEnv(): Readonly<Record<string, string | undefined>> {
  const runtime = globalThis as { process?: { env?: Record<string, string | undefined> } }
  return runtime.process?.env ?? {}
}

/** Resolves the configured model id from `env` (defaults to the process environment). */
export function resolveModelId(
  env: Readonly<Record<string, string | undefined>> = readProcessEnv()
): string {
  const configured = env[MODEL_ID_ENV_VAR]
  return configured && configured.trim().length > 0 ? configured.trim() : DEFAULT_MODEL_ID
}

/**
 * The default `LanguageModel` for this deployment: the resolved gateway
 * model id, resolved to a `LanguageModelV4` instance via the gateway
 * provider and wrapped with `extractJsonMiddleware()` so fenced JSON
 * responses parse instead of throwing `structured_output_failed` (see the
 * file header). Building the model here (rather than handing back a bare
 * string) still reads no credential at import time — `gateway.languageModel`
 * only *configures* the model; auth happens lazily on the first actual
 * request, resolved by `@ai-sdk/gateway` exactly as before.
 *
 * Callers (tests, and `apps/web`) can always supply their own `model`
 * instead — this is only the fallback used when none is given, so unit tests
 * never need a real key, and an injected model is never wrapped.
 */
export function getDefaultModel(): LanguageModel {
  return wrapLanguageModel({
    model: gateway.languageModel(resolveModelId()),
    middleware: extractJsonMiddleware(),
  })
}
