import type { NextConfig } from "next"

const nextConfig: NextConfig = {
  // Disabled deliberately, not by default omission — see the long comment
  // below before ever re-enabling this.
  //
  // Root cause of the Studio preview canvas rendering black / going into
  // its "미리보기를 불러오지 못했어요" error state on first load (verified
  // by reading `@react-three/fiber@9.7.0`'s source, not guessed):
  //
  // `<Canvas>` (`CanvasImpl` in
  // `@react-three/fiber/dist/react-three-fiber.esm.js`) mounts via a
  // `useIsomorphicLayoutEffect` with an empty cleanup-only `useEffect(() =>
  // { ... return () => unmountComponentAtNode(canvas) }, [])`.
  // `unmountComponentAtNode` (in `dist/events-*.esm.js`) unconditionally
  // schedules `state.gl.forceContextLoss()` via `setTimeout(..., 500)` —
  // with no check for whether the same canvas got reactivated before that
  // timeout fires.
  //
  // Next's app router runs React Strict Mode by default in dev (true since
  // Next 13.5.1). Strict Mode double-invokes effects synchronously on
  // mount (mount -> cleanup -> mount again) as a diagnostic. For
  // `PrevizCanvas`, that means: WebGLRenderer created -> `canvas` unmount
  // effect fires immediately, queuing the 500ms `forceContextLoss()` ->
  // Strict Mode's second mount pass reuses the *same* `root.current` ref
  // (it's never nulled out) and the *same* live renderer/store, so
  // rendering continues normally on the same context. ~500ms later the
  // still-pending, never-cancelled timeout fires and force-loses that
  // now-live, actively-rendering context. The panel's
  // `webglcontextlost` listener (`preview-canvas-panel.tsx`) correctly
  // reacts to this — the failure is real, just spurious: R3F's own
  // `configure()` never runs twice and never touches
  // `gl.shadowMap.type`/renderer creation more than once, so this was
  // never about our container being 0×0 or about `CameraRig` clobbering
  // the camera — verified by reproducing the exact same "Context Lost" ~
  // 500ms after mount with `reactStrictMode` left on, and by it
  // disappearing across `/studio/alley-encounter`,
  // `/studio/single-actor-monologue`, `/studio/max-bounds` (each checked
  // in a fresh tab, zero console errors) once this flag is off.
  //
  // This is an open upstream defect
  // (https://github.com/pmndrs/react-three-fiber/issues/1004 — "Allow
  // opting out of forceContextLoss()"; not fixed as of 9.7.0, the current
  // `latest`), not something fixable from `apps/web` or
  // `packages/previz-runtime/src/react` — R3F's `unmountComponentAtNode`
  // is internal, and monkey-patching `gl.forceContextLoss` to a no-op from
  // our side would silently break real cleanup (navigating away from
  // Studio would leak the WebGL context instead of releasing it, eventually
  // exhausting the browser's ~16-context-per-page limit). Disabling Strict
  // Mode is a dev-only trade-off: it only suppresses this double-invoke
  // diagnostic (here and app-wide) in development, and has zero effect on
  // production builds, where React never double-invokes effects and this
  // path can't trigger.
  reactStrictMode: false,
  // `@previz/scene-graph` and `@previz/previz-runtime` ship raw
  // TypeScript source (their `exports` map points at `./src/**/*.ts(x)`,
  // not a prebuilt `dist/`). `transpilePackages` is needed so Next runs
  // these packages' source through its TS/JSX transform instead of
  // treating them as prebuilt npm packages.
  transpilePackages: ["@workspace/ui", "@previz/scene-graph", "@previz/previz-runtime"],
}

export default nextConfig
