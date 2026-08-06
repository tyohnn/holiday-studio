import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // `@previz/scene-graph` and `@previz/previz-runtime` ship raw
  // TypeScript source (their `exports` map points at `./src/**/*.ts(x)`,
  // not a prebuilt `dist/`). `transpilePackages` is needed so Next runs
  // these packages' source through its TS/JSX transform instead of
  // treating them as prebuilt npm packages.
  transpilePackages: ["@workspace/ui", "@previz/scene-graph", "@previz/previz-runtime"],
}

export default nextConfig
