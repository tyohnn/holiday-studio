/**
 * Setup for the "jsdom" Vitest project only (see `vitest.config.ts`) — never
 * loaded by the "node" project, so it can't affect the existing 40 tests.
 *
 * - `@testing-library/jest-dom` adds the DOM-shaped matchers the new
 *   component tests use (`toBeDisabled`, `toHaveFocus`, `toHaveAttribute`, …).
 * - `cleanup()` unmounts whatever `render()` mounted after every test, so one
 *   test's DOM never leaks into the next (Testing Library does this
 *   automatically in most frameworks' setups, but Vitest needs it wired
 *   explicitly).
 */
import "@testing-library/jest-dom/vitest"
import { cleanup } from "@testing-library/react"
import { afterEach } from "vitest"

afterEach(() => {
  cleanup()
})

/**
 * jsdom has no real layout engine and never implements `ResizeObserver`
 * (verified against the installed jsdom@30: `"ResizeObserver" in window`
 * is `false`). `@workspace/ui`'s `Slider` (`@base-ui/react/slider`, used
 * by `ShotTimeline` — F-PS-004) measures itself via `ResizeObserver` on
 * mount and stays `visibility: hidden` (and so invisible to
 * `getByRole`/accessible-name queries) until that first callback fires.
 * Without a polyfill it would simply hang there forever under jsdom,
 * which would make the Shot Timeline's scrub slider untestable through
 * Testing Library's normal accessible queries — the exact gap this task
 * exists to close. This stub only needs to fire once with a plausible
 * non-zero size to let the component exit its "not yet measured" state;
 * it does not need to track real layout, since nothing under test here
 * asserts on pixel geometry.
 */
class ResizeObserverStub implements ResizeObserver {
  #callback: ResizeObserverCallback

  constructor(callback: ResizeObserverCallback) {
    this.#callback = callback
  }

  observe(target: Element): void {
    queueMicrotask(() => {
      const rect: DOMRectReadOnly = {
        width: 240,
        height: 24,
        top: 0,
        left: 0,
        bottom: 24,
        right: 240,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }
      const entry = { target, contentRect: rect } as ResizeObserverEntry
      this.#callback([entry], this)
    })
  }

  unobserve(): void {}
  disconnect(): void {}
}

globalThis.ResizeObserver ??= ResizeObserverStub

/**
 * jsdom also has no real layout engine, so every element's
 * `getBoundingClientRect()` is a zeroed rect. Base UI's `Slider` divides by
 * its control's measured width to place the thumb (`SliderThumb.js`'s
 * `getInsetPosition`); with an all-zero rect that division is `0 / 0`
 * (`NaN`), which — same as the un-fired-`ResizeObserver` case above — never
 * clears the thumb's `visibility: hidden`, this time regardless of the
 * `ResizeObserver` polyfill. A fixed non-zero rect for every element sidesteps
 * that specific division without pretending jsdom can do real layout —
 * nothing in this suite asserts on pixel geometry, only on keyboard
 * operability and DOM/ARIA state.
 */
const FIXED_RECT: DOMRect = {
  width: 240,
  height: 24,
  top: 0,
  left: 0,
  bottom: 24,
  right: 240,
  x: 0,
  y: 0,
  toJSON: () => ({}),
}
Element.prototype.getBoundingClientRect = () => FIXED_RECT
