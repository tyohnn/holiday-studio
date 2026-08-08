import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { defineConfig } from "vitest/config"

/**
 * The model-layer harness (`04-agent.md` §7's "모델 층"): the representative
 * prompts and revision scenarios against a real model. Slow, costs money, and
 * is not deterministic — kept out of `vitest.config.ts` (the default `test`
 * task) on purpose. Run explicitly via `pnpm test:model`; the suites skip
 * themselves when no AI Gateway credential is configured.
 *
 * Credential loading mirrors `packages/storage/vitest.config.ts`: a gitignored
 * `.env.test` next to this file, with real environment variables always
 * winning over it (normal dotenv precedence). Without this, `pnpm test:model`
 * silently skipped everything unless the key happened to be exported in the
 * shell — the failure mode looked identical to "no key at all", which is
 * exactly the ambiguity the release gate cannot afford.
 *
 * This file sits outside tsconfig.json's `include`, so it can use `node:fs`
 * and bare `process` without this package's ambient shim.
 */

const here = path.dirname(fileURLToPath(import.meta.url))
const envTestFilePath = path.join(here, ".env.test")

/**
 * `AI_GATEWAY_API_KEY` / `VERCEL_OIDC_TOKEN` are the two credentials
 * `@ai-sdk/gateway` resolves, in that order. `PREVIZ_AGENT_MODEL_ID`
 * overrides the default model id for a run.
 */
const TEST_ENV_KEYS = [
  "AI_GATEWAY_API_KEY",
  "VERCEL_OIDC_TOKEN",
  "PREVIZ_AGENT_MODEL_ID",
] as const

function stripQuotes(value: string): string {
  if (value.length >= 2) {
    const first = value[0]
    const last = value[value.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return value.slice(1, -1)
    }
  }
  return value
}

function readDotEnvTestFile(): Record<string, string> {
  const result: Record<string, string> = {}
  if (!existsSync(envTestFilePath)) return result

  const contents = readFileSync(envTestFilePath, "utf8")
  for (const rawLine of contents.split("\n")) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue

    const eq = line.indexOf("=")
    if (eq === -1) continue

    const key = line.slice(0, eq).trim()
    const value = stripQuotes(line.slice(eq + 1).trim())
    if (key) result[key] = value
  }
  return result
}

function buildTestEnv(): Record<string, string> {
  const merged: Record<string, string> = { ...readDotEnvTestFile() }
  for (const key of TEST_ENV_KEYS) {
    const fromRealEnv = process.env[key]
    if (fromRealEnv) merged[key] = fromRealEnv
  }
  return merged
}

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests-model/**/*.test.ts"],
    testTimeout: 120_000,
    env: buildTestEnv(),
  },
})
