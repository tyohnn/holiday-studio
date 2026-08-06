import {
  IconAspectRatio,
  IconClock,
  IconMovie,
  IconUsers,
} from "@tabler/icons-react"

const CONSTRAINTS = [
  { icon: IconAspectRatio, label: "9:16" },
  { icon: IconClock, label: "5~15초" },
  { icon: IconMovie, label: "샷 최대 3개" },
  { icon: IconUsers, label: "배우 최대 2명" },
] as const

/**
 * Quiet strip communicating the v0.1 scope contract (D-08: limits are
 * enforced server-side by the validator — this is UI communication only,
 * not the enforcement). Meaning is carried by icon + text together, never
 * by color alone.
 */
export function ConstraintsStrip() {
  return (
    <ul
      aria-label="Previz Studio v0.1 제작 범위"
      className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground"
    >
      {CONSTRAINTS.map(({ icon: Icon, label }) => (
        <li key={label} className="flex items-center gap-1.5">
          <Icon className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </li>
      ))}
    </ul>
  )
}
