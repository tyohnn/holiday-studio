import { defineConfig } from "vitest/config"

/**
 * The model-layer harness (`04-agent.md` §7's "모델 층"): the 10
 * representative prompts against a real model. Slow, costs money, and is
 * not deterministic — kept out of `vitest.config.ts` (the default `test`
 * task) on purpose. Run explicitly via `pnpm test:model`; skips itself
 * when no API key is configured (see `tests-model/representative-prompts.test.ts`).
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests-model/**/*.test.ts"],
    testTimeout: 120_000,
  },
})
