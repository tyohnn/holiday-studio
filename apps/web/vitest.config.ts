import path from "node:path"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

const dirname = path.dirname(fileURLToPath(import.meta.url))

// Same house pattern as packages/scene-graph/vitest.config.ts. Studio's
// timeline math (apps/web/lib/studio/*) is pure and runs fine under plain
// Node — no jsdom/WebGL needed, so we deliberately don't reach for one here.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
  },
  resolve: {
    alias: {
      "@": dirname,
    },
  },
})
