"use client"

/**
 * F-PS-003: "런타임 오류가 편집 중인 프로젝트를 손상시켜서는 안 된다" — a
 * WebGL context loss or a thrown render error inside `PrevizCanvas` must
 * surface as a recoverable error state, not take down the whole Studio
 * screen. React only offers class components for catching render errors
 * (`getDerivedStateFromError`/`componentDidCatch`), hence the class here.
 *
 * The scene graph itself is never touched by this boundary — retrying just
 * remounts the canvas subtree (via the parent bumping `resetKey`), which is
 * safe precisely because the runtime never mutates `graph` (§7 of
 * `docs/architecture/03-runtime.md`).
 */

import { Component, type ReactNode } from "react"

type CanvasErrorBoundaryProps = {
  children: ReactNode
  fallback: (retry: () => void) => ReactNode
  /** Bumping this externally also clears a previously-caught error (e.g. after a retry remounts the subtree). */
  resetKey: unknown
}

type CanvasErrorBoundaryState = { error: Error | null }

export class CanvasErrorBoundary extends Component<CanvasErrorBoundaryProps, CanvasErrorBoundaryState> {
  state: CanvasErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): CanvasErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: { componentStack?: string | null }): void {
    // Runtime errors here must not be silently swallowed (F-PS-003).
    console.error("[Studio] Preview Canvas runtime error", error, info.componentStack)
  }

  componentDidUpdate(prevProps: CanvasErrorBoundaryProps): void {
    if (this.state.error && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ error: null })
    }
  }

  private retry = (): void => {
    this.setState({ error: null })
  }

  render(): ReactNode {
    if (this.state.error) {
      return this.props.fallback(this.retry)
    }
    return this.props.children
  }
}
