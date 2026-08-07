/**
 * Actor legend (F-PS-006 / US-PS-006). Every actor is identified by its
 * color tag *and* its text label ("A"/"B") *and* its name, all rendered
 * together — never color alone (F-PS-006 "색만으로 의미 전달 금지"; same
 * rule `ActorRig.tsx` follows in-canvas with its billboard label).
 */

import type { Actor } from "@previz/scene-graph"

export type ActorLegendProps = { actors: readonly Actor[] }

export function ActorLegend({ actors }: ActorLegendProps) {
  return (
    <ul aria-label="배우 목록" className="flex flex-wrap items-center gap-3">
      {actors.map((actor) => (
        <li key={actor.id} className="flex items-center gap-1.5 text-xs text-white/80">
          <span
            aria-hidden="true"
            className="flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold text-white ring-1 ring-white/30"
            style={{ backgroundColor: actor.colorTag.hex }}
          >
            {actor.label}
          </span>
          <span>
            <span className="sr-only">배우 {actor.label}: </span>
            {actor.name}
          </span>
        </li>
      ))}
    </ul>
  )
}
