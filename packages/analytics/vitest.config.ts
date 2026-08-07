import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { defineConfig } from "vitest/config"

// This file sits outside tsconfig.json's `include` (["src", "tests"]), so
// it isn't part of this package's `tsc --noEmit` program — that's why it
// can freely use `node:fs`/`node:path`/`node:url` and bare `process`
// without the ambient shim in `src/ambient.d.ts` (see that file's header
// for why @types/node isn't available to the rest of the package).
//
// Mirrors packages/storage/vitest.config.ts: loads `.env.test` (gitignored
// — see README.md "Running tests") and injects it as `test.env`, which
// Vitest applies to `process.env` inside every test worker. Real env vars
// set before the run always win over the file, matching normal dotenv
// precedence. `SUPABASE_ANON_KEY` is additional to storage's set — the
// integration suite here proves `anon` cannot read `analytics_events`
// (F-PS-011), which storage's suite never needed to do directly.

const here = path.dirname(fileURLToPath(import.meta.url))
const envTestFilePath = path.join(here, ".env.test")
const TEST_ENV_KEYS = [
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_ANON_KEY",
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
  const fromFile = readDotEnvTestFile()
  const merged: Record<string, string> = { ...fromFile }
  for (const key of TEST_ENV_KEYS) {
    const fromRealEnv = process.env[key]
    if (fromRealEnv) merged[key] = fromRealEnv
  }
  return merged
}

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    env: buildTestEnv(),
  },
})
