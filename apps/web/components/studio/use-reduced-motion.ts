"use client"

import { useSyncExternalStore } from "react"

const QUERY = "(prefers-reduced-motion: reduce)"

function subscribe(onStoreChange: () => void): () => void {
  const mql = window.matchMedia(QUERY)
  mql.addEventListener("change", onStoreChange)
  return () => mql.removeEventListener("change", onStoreChange)
}

function getSnapshot(): boolean {
  return window.matchMedia(QUERY).matches
}

/** No `matchMedia` on the server — default to full motion until the client subscribes. */
function getServerSnapshot(): boolean {
  return false
}

/**
 * `docs/architecture/03-runtime.md` §4: "prefers-reduced-motion이면 노이즈
 * 진폭을 0으로 만든다." — `evaluate`/`PrevizCanvas` take `reducedMotion` as
 * a plain boolean prop (no `matchMedia` calls inside the pure/runtime
 * layers), so *something* in the app has to read the media query and pass
 * the result down. This hook is that one place, built on
 * `useSyncExternalStore` (the React-recommended way to subscribe to an
 * external, mutable source like a `MediaQueryList`) rather than an
 * effect + `setState`.
 */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)
}
