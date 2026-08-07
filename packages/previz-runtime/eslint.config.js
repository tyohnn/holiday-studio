import { config } from "@workspace/eslint-config/react-internal"

/** @type {import("eslint").Linter.Config} */
export default [
  ...config,
  {
    // `src/react/**` is entirely R3F (`docs/architecture/03-runtime.md`
    // §5): its JSX intrinsics (`<mesh position={...}>`,
    // `<capsuleGeometry args={...}>`, ...) are three.js properties, not
    // DOM ones, so `react/no-unknown-property` doesn't know about them.
    // Mutating objects returned from `useThree()`
    // (`camera.position.set(...)`) is R3F's documented imperative-update
    // pattern, not accidental hook-state mutation, so
    // `react-hooks/immutability` doesn't apply here either.
    files: ["src/react/**/*.{ts,tsx}"],
    rules: {
      "react/no-unknown-property": "off",
      "react-hooks/immutability": "off",
    },
  },
]
