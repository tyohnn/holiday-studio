/**
 * Deterministic, seedable PRNG (D-04 / §4: "handheld는 graph.id 시드 PRNG
 * 기반 저주파 노이즈. 시드가 고정이므로 결정론 유지").
 *
 * This is the *only* place in the package allowed to look like randomness.
 * It is seeded once from a string (never from `Date.now()`/`Math.random()`)
 * and is used to derive a handful of fixed noise parameters — not called
 * per frame — so the resulting `t -> offset` function stays a pure,
 * continuous function of time (see `createHandheldNoise` in `camera.ts`).
 */

/** FNV-1a string hash -> 32-bit unsigned seed. */
export function hashStringToSeed(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/** mulberry32 — small, fast, deterministic PRNG. Returns a `() => number in [0,1)` generator. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return function next(): number {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
