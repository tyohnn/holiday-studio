import path from "node:path"
import { fileURLToPath } from "node:url"
import { defineConfig } from "vitest/config"

const dirname = path.dirname(fileURLToPath(import.meta.url))
const aliasResolve = { alias: { "@": dirname } }

// Two Vitest "projects" (the modern replacement for a separate
// `vitest.workspace.ts` — both run from this one config, in one `vitest run`,
// and are reported/aggregated together):
//
// - "node": the original house pattern (same as
//   `packages/scene-graph/vitest.config.ts`). Pure logic — `lib/studio/*`,
//   `lib/session.ts`, Server Actions, workflow steps — runs fine under plain
//   Node with no jsdom/WebGL/React involved, so it deliberately stays here
//   rather than paying jsdom's cost for files that don't touch the DOM.
// - "jsdom": added for this task (docs/audit/00-summary.md §G-7 — component
//   tests were previously *impossible*: no jsdom environment, no
//   `@testing-library/*`). Only `*.test.tsx` files opt into it, so the
//   existing 40 Node tests keep their exact environment and cannot regress.
//
// The jsdom project intentionally does NOT use `@vitejs/plugin-react`: the
// installed `@vitejs/plugin-react@6.0.5` declares a peer on `vite@^8`, but
// this workspace's `vite` (pulled in transitively by `vitest@3.2.7`) is
// `7.3.6` — pnpm resolved the pair anyway, and the plugin's ESM entry then
// fails at import time with `ERR_PACKAGE_PATH_NOT_EXPORTED` for
// `vite/internal` (that subpath only exists in vite 8's `exports` map).
// Fixing that properly means bumping `vite`, which needs `pnpm install` —
// out of scope for this task (hard constraint: no installs). JSX itself
// doesn't need the plugin to run under Vitest: esbuild (Vite's built-in,
// dependency-free transformer) handles `.tsx` natively, so setting
// `esbuild.jsx: "automatic"` here gets the React 19 automatic runtime
// (`react/jsx-runtime`) without it. What the plugin would add on top —
// Fast Refresh, `@babel/plugin-transform-react-jsx-*` — is dev-server/HMR
// machinery that a one-shot `vitest run` never uses anyway.
export default defineConfig({
  test: {
    projects: [
      {
        resolve: aliasResolve,
        test: {
          name: "node",
          environment: "node",
          include: ["tests/**/*.test.ts"],
        },
      },
      {
        esbuild: { jsx: "automatic", jsxImportSource: "react" },
        resolve: aliasResolve,
        test: {
          name: "jsdom",
          environment: "jsdom",
          include: ["tests/**/*.test.tsx"],
          setupFiles: ["./tests/setup/vitest-setup.ts"],
          css: true,
        },
      },
    ],
  },
  resolve: aliasResolve,
})
