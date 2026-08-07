import Link from "next/link"
import type { SceneGraph } from "@previz/scene-graph"
import type { Project } from "@previz/storage"
import { Badge } from "@workspace/ui/components/badge"

import { DeleteProjectDialog } from "@/components/works/delete-project-dialog"
import { ProjectThumbnail } from "@/components/works/project-thumbnail"
import { formatUpdatedAt } from "@/lib/works/format-updated-at"
import { presentProjectStatus } from "@/lib/works/project-status"

export type ProjectCardProps = {
  project: Project
  /** Latest stored version's graph, or `null` if the project has none yet (still generating, or generation failed before ever saving one). */
  graph: SceneGraph | null
}

// F-PS-010 / PG-PS-003 project card: thumbnail, title, last-modified,
// status, open, delete.
export function ProjectCard({ project, graph }: ProjectCardProps) {
  const status = presentProjectStatus(project.status)

  return (
    <li className="flex flex-col overflow-hidden rounded-3xl bg-card ring-1 ring-foreground/5 dark:ring-foreground/10">
      <Link
        href={`/studio/${project.id}`}
        className="relative block aspect-9/16 w-full bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {graph ? (
          <ProjectThumbnail graph={graph} />
        ) : (
          <div className="flex h-full w-full items-center justify-center px-3 text-center text-xs text-white/50">
            {project.status === "failed" ? "미리보기를 만들지 못했어요" : "생성 준비 중…"}
          </div>
        )}
        <span className="absolute top-2 right-2">
          <Badge variant={status.badgeVariant}>{status.label}</Badge>
        </span>
      </Link>

      <div className="flex items-center justify-between gap-2 p-3">
        <div className="min-w-0">
          <Link
            href={`/studio/${project.id}`}
            className="block truncate text-sm font-medium hover:underline"
          >
            {project.title}
          </Link>
          <p className="text-xs text-muted-foreground">
            {formatUpdatedAt(project.updatedAt)}
          </p>
        </div>
        <DeleteProjectDialog projectId={project.id} projectTitle={project.title} />
      </div>
    </li>
  )
}
