"use client"

/**
 * Studio Actions (PG-PS-002: "Actions | Export / Share / History | 모달로
 * 분기"). This is the entry point `docs/audit/00-summary.md` §G-2/§G-3 flags
 * as entirely missing — `studio-shell.tsx` had Preview/Timeline/Chat and no
 * Export/Share affordance anywhere. History already lives inside Agent Chat
 * (that panel's file header explains why: a version *is* the durable record
 * of one chat turn, so a separate history area would duplicate it) — this
 * bar only adds the two genuinely missing actions.
 *
 * Styled to match `ShotTimeline`'s card (`rounded-3xl bg-card ring-1
 * ring-foreground/5`) rather than inventing a new visual language, per the
 * task's "must not look bolted on."
 */

import { ExportDialog } from "@/components/studio/export-dialog"
import { ShareDialog } from "@/components/studio/share-dialog"
import type { RequestExportOptions } from "@/components/studio/preview-canvas-panel"
import type { EncodePrevizResult } from "@previz/previz-runtime/capture"
import type { SceneGraph } from "@previz/scene-graph"

export type StudioActionsProps = {
  projectId: string
  graph: SceneGraph
  /** `null` for read-only fixture scenes or a project with no stored version yet. */
  latestVersionId: string | null
  readOnly: boolean
  canvasReady: boolean
  requestExport: (options: RequestExportOptions) => Promise<EncodePrevizResult>
}

export function StudioActions({
  projectId,
  graph,
  latestVersionId,
  readOnly,
  canvasReady,
  requestExport,
}: StudioActionsProps) {
  return (
    <div className="flex flex-col gap-2 rounded-3xl bg-card p-4 ring-1 ring-foreground/5 dark:ring-foreground/10">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-heading text-sm font-medium">Actions</h2>
        <ExportDialog
          projectId={projectId}
          graph={graph}
          latestVersionId={latestVersionId}
          canvasReady={canvasReady}
          requestExport={requestExport}
        />
        <ShareDialog
          projectId={projectId}
          latestVersionId={latestVersionId}
          readOnly={readOnly}
        />
      </div>

      {!canvasReady && (
        <p className="text-xs text-muted-foreground">
          미리보기가 준비되면 내보내기를 시작할 수 있어요.
        </p>
      )}
      {readOnly && (
        <p className="text-xs text-muted-foreground">
          데모 씬은 공유를 지원하지 않아요.
        </p>
      )}
    </div>
  )
}
