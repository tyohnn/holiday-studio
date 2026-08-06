import { badgeVariants } from "@workspace/ui/components/badge"
import { cn } from "@workspace/ui/lib/utils"

type PromptChipProps = {
  label: string
  onSelect: () => void
}

/**
 * A clickable example-prompt chip. Reuses the Badge visual language but
 * renders as a real <button> so it stays keyboard-reachable and announces
 * correctly to assistive tech (a Badge alone is not interactive).
 */
export function PromptChip({ label, onSelect }: PromptChipProps) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        badgeVariants({ variant: "outline" }),
        "h-auto cursor-pointer rounded-full px-3 py-1.5 text-sm font-normal transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30"
      )}
    >
      {label}
    </button>
  )
}
