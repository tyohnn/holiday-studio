/**
 * `setupUser()` — the only way this suite should create a user-event session.
 *
 * `userEvent.setup()` defaults to `delay: 0`, which is not "no delay": it
 * awaits a real `setTimeout(…, 0)` between every keystroke and pointer event.
 * Each of those yields to the macrotask queue, and under parallel test load a
 * single turn can take tens of milliseconds — so typing one sentence costs
 * seconds and a test blows past Vitest's 5s default. Captured failure, from a
 * full-suite run:
 *
 *     FAIL |jsdom| tests/compose-panel.test.tsx > F-PS-001 · an empty submit …
 *     Error: Test timed out in 5000ms.
 *
 * It reproduced in roughly 1 of 5 runs and never in isolation — the signature
 * of a wall-clock dependency, not a logic error. `delay: null` removes the
 * dependency instead of hiding it: user-event dispatches its events without
 * going through timers at all, so a test's duration no longer tracks how busy
 * the machine is.
 *
 * This lives in one place rather than as 20-odd inline `{ delay: null }`
 * literals so the reasoning cannot drift, and so a new test file gets the
 * right behavior by reaching for the obvious helper. Raising `testTimeout`
 * would have left the same non-determinism in place with a bigger margin —
 * exactly what AGENTS.md's "테스트는 결정론적이어야 한다. 시간·난수·네트워크에
 * 의존하면 주입 가능한 형태로 바꾼다" rules out.
 */

import userEvent from "@testing-library/user-event"

export function setupUser() {
  return userEvent.setup({ delay: null })
}
