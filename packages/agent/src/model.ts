/**
 * Model provider module (task spec item 6): model selection goes through
 * one place so the model id is configurable by env, defaults to a current
 * Claude model, and the API key is never hardcoded — `createAnthropic()`
 * reads `ANTHROPIC_API_KEY` from the environment itself (the standard
 * `@ai-sdk/anthropic` `loadApiKey` behavior), so this file never touches
 * the key directly.
 */

import { createAnthropic } from "@ai-sdk/anthropic"
import type { LanguageModel } from "ai"

/** Env var name used to override the model id. */
const MODEL_ID_ENV_VAR = "PREVIZ_AGENT_MODEL_ID"

/**
 * Default model id — a current Claude model, as required by the task spec.
 * Overridable per-deployment via `PREVIZ_AGENT_MODEL_ID` without a code
 * change.
 */
export const DEFAULT_MODEL_ID = "claude-sonnet-5"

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

let cachedProvider: ReturnType<typeof createAnthropic> | undefined

function getProvider(): ReturnType<typeof createAnthropic> {
  cachedProvider ??= createAnthropic()
  return cachedProvider
}

/**
 * Builds the default `LanguageModel` for this deployment. Callers (tests,
 * and `apps/web`) can always supply their own `model` instead — this is
 * only the fallback used when none is given, so unit tests never need a
 * real API key.
 */
export function getDefaultModel(): LanguageModel {
  return getProvider()(resolveModelId())
}
