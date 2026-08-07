import { useState } from "react"
import { describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { alleyEncounter } from "@previz/scene-graph/fixtures"
import type { Shot } from "@previz/scene-graph"

import { ShotTimeline } from "@/components/studio/shot-timeline"
import { resolvePlayStartTime, totalDurationFromShots } from "@/lib/studio/timeline"

/**
 * F-PS-004 / US-PS-003 — Shot Timeline. `ShotTimeline` itself
 * (`components/studio/shot-timeline.tsx`) is a controlled component: it
 * owns no state of its own, so this harness reproduces the exact wiring
 * `StudioShell` + `useStudioClock` use (`studio-shell.tsx`,
 * `use-studio-clock.ts` — both off-limits to edit here, another agent owns
 * `components/studio/`) — same play/pause/restart/scrub contract, same
 * `resolvePlayStartTime` replay-after-end rule — but swaps the real hook's
 * `requestAnimationFrame` wall clock for directly-set state.
 *
 * That swap is deliberate, not a shortcut: AGENTS.md's TDD discipline
 * requires deterministic tests ("시간·난수·네트워크에 의존하면 주입
 * 가능한 형태로 바꾼다"), and the real clock ties `t` to
 * `performance.now()` — asserting "reaches the end" would otherwise mean
 * an actual 9-second sleep per test. `advanceToEnd` below performs exactly
 * the state transition `useStudioClock`'s `tick` makes the instant it
 * crosses `durationSec` (see that file: `tRef.current = durationSec;
 * setT(durationSec); setPlaying(false)`), so what's under test is still
 * the real "replay after the end" behavior of `ShotTimeline` +
 * `resolvePlayStartTime`, just entered without waiting on a clock.
 */
function ShotTimelineHarness({ shots }: { shots: readonly Shot[] }) {
  const total = totalDurationFromShots(shots)
  const [t, setT] = useState(0)
  const [playing, setPlaying] = useState(false)

  return (
    <div>
      <ShotTimeline
        shots={shots}
        t={t}
        playing={playing}
        onPlay={() => {
          setT(resolvePlayStartTime(t, total))
          setPlaying(true)
        }}
        onPause={() => setPlaying(false)}
        onRestart={() => {
          setT(0)
          setPlaying(false)
        }}
        onScrub={(nextT) => {
          setPlaying(false)
          setT(nextT)
        }}
      />
      <button
        type="button"
        onClick={() => {
          setT(total)
          setPlaying(false)
        }}
      >
        (test harness) simulate reaching the end
      </button>
    </div>
  )
}

const shots = alleyEncounter.shots // 3 shots, 3s each, 9s total

describe("F-PS-004 / US-PS-003 · Shot Timeline", () => {
  it("F-PS-004 · shot segment buttons are keyboard-reachable, show visible focus, and jump the cursor/shot/time readout in sync", async () => {
    const user = userEvent.setup()
    render(<ShotTimelineHarness shots={shots} />)

    const shotButtons = screen.getAllByRole("button", { name: /로 이동/ })
    expect(shotButtons).toHaveLength(3)

    // Starts on shot 1 — the readout and aria-current agree before any interaction.
    expect(screen.getByTestId("current-shot")).toHaveTextContent("1")
    expect(shotButtons[0]).toHaveAttribute("aria-current", "true")

    // Reachable by focusing directly (a real Tab walk would also cross the
    // Textarea/chips from other panes in the full page — this isolates the
    // control itself) and operable with Enter, not just a pointer click.
    shotButtons[2]!.focus()
    expect(shotButtons[2]).toHaveFocus()
    await user.keyboard("{Enter}")

    // shot_3 starts at t=6s — cursor/shot/time all move together.
    expect(screen.getByTestId("current-shot")).toHaveTextContent("3")
    expect(shotButtons[2]).toHaveAttribute("aria-current", "true")
    expect(shotButtons[0]).not.toHaveAttribute("aria-current")
    expect(screen.getByText("0:06.0")).toBeInTheDocument()
  })

  it("F-PS-004 · the scrub slider is keyboard-operable and keeps the shot/time readout synchronized", async () => {
    const user = userEvent.setup()
    render(<ShotTimelineHarness shots={shots} />)

    // `findByRole` (not `getByRole`): Base UI's Slider thumb starts
    // `visibility: hidden` until its `ResizeObserver` callback fires at
    // least once (see `tests/setup/vitest-setup.ts`'s polyfill) — that
    // happens on a microtask, one tick after this initial render.
    const slider = await screen.findByRole("slider")
    slider.focus()
    expect(slider).toHaveFocus()

    // Jump straight to the end via the End key (standard slider keyboard
    // semantics) — lands mid shot_3 and both readouts follow.
    await user.keyboard("{End}")

    expect(screen.getByTestId("current-shot")).toHaveTextContent("3")
    expect(screen.getByText("0:09.0")).toBeInTheDocument()
  })

  it("F-PS-004 · play/pause/restart are keyboard-operable with visible focus, and reflect state via the accessible name", async () => {
    const user = userEvent.setup()
    render(<ShotTimelineHarness shots={shots} />)

    const playButton = screen.getByRole("button", { name: "재생" })
    playButton.focus()
    expect(playButton).toHaveFocus()
    await user.keyboard("{Enter}")

    // Play and Pause render from the same `<Button>` call site in
    // `ShotTimeline` (`playing ? <Button onClick={onPause} .../> : <Button
    // onClick={onPlay} .../>`) — React reconciles that as one persistent
    // DOM node with swapped props, not an unmount/remount, so focus
    // carries across the Play → Pause → Play toggle. That's exactly what
    // "visible focus state" requires: a keyboard user's focus ring
    // shouldn't jump or vanish just because the label/icon changed under it.
    const pauseButton = screen.getByRole("button", { name: "일시정지" })
    expect(pauseButton).toBeInTheDocument()
    expect(pauseButton).toHaveFocus()

    await user.keyboard(" ")
    expect(screen.getByRole("button", { name: "재생" })).toBeInTheDocument()

    // Move away from t=0 first so restart is a real, observable transition.
    await user.click(screen.getAllByRole("button", { name: /로 이동/ })[1]!)
    expect(screen.getByTestId("current-shot")).toHaveTextContent("2")

    const restartButton = screen.getByRole("button", { name: "처음부터 다시 재생" })
    restartButton.focus()
    expect(restartButton).toHaveFocus()
    await user.keyboard("{Enter}")

    expect(screen.getByTestId("current-shot")).toHaveTextContent("1")
    expect(screen.getByText("0:00.0")).toBeInTheDocument()
  })

  it("F-PS-004 · playing past the end allows replay from the start (US-PS-003)", async () => {
    const user = userEvent.setup()
    render(<ShotTimelineHarness shots={shots} />)

    await user.click(screen.getByText("(test harness) simulate reaching the end"))

    // Reached the end: paused, cursor at the last shot / total duration.
    expect(screen.getByRole("button", { name: "재생" })).toBeInTheDocument()
    expect(screen.getByTestId("current-shot")).toHaveTextContent("3")
    expect(screen.getByText("0:09.0")).toBeInTheDocument()

    // Pressing Play again — not stuck, not a no-op — restarts from 0.
    await user.click(screen.getByRole("button", { name: "재생" }))

    expect(screen.getByTestId("current-shot")).toHaveTextContent("1")
    expect(screen.getByText("0:00.0")).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "일시정지" })).toBeInTheDocument()
  })
})
