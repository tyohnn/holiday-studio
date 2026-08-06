/**
 * F-PS-010 project card thumbnail (D-06 — see `@/lib/works/thumbnail`'s
 * header for why this is a projected `t = 0` frame instead of an image
 * column). Plain `<svg>`, no `<canvas>`/WebGL — cheap enough to render once
 * per card in a list (task spec item 3).
 */

import { projectSceneThumbnail } from "@/lib/works/thumbnail"
import type { SceneGraph } from "@previz/scene-graph"

export type ProjectThumbnailProps = {
  graph: SceneGraph
}

const VIEW_WIDTH = 180
const VIEW_HEIGHT = 320
const ACTOR_BASE_RADIUS = 20

export function ProjectThumbnail({ graph }: ProjectThumbnailProps) {
  const thumbnail = projectSceneThumbnail(graph)

  return (
    <svg
      viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
      className="h-full w-full"
      role="img"
      aria-label={`${graph.meta.title} 미리보기`}
    >
      <rect width={VIEW_WIDTH} height={VIEW_HEIGHT} fill={thumbnail.backgroundHex} />
      <rect
        x={0}
        y={VIEW_HEIGHT * 0.72}
        width={VIEW_WIDTH}
        height={VIEW_HEIGHT * 0.28}
        fill={thumbnail.groundHex}
        opacity={0.35}
      />
      {thumbnail.actors.map((actor) => {
        const cx = actor.xPct * VIEW_WIDTH
        const cy = actor.yPct * VIEW_HEIGHT
        const r = ACTOR_BASE_RADIUS * actor.scale
        return (
          <g key={actor.id}>
            <circle cx={cx} cy={cy} r={r} fill={actor.hex} opacity={0.9} />
            {/* F-PS-006: color alone never carries identity — the label rides along, same rule ActorLegend follows. */}
            <text
              x={cx}
              y={cy}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={r * 0.8}
              fontWeight={600}
              fill="#ffffff"
            >
              {actor.label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
