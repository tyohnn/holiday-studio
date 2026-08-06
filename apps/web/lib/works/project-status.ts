import type { ProjectStatus } from "@previz/storage"

/**
 * F-PS-010 "draft, ready, export failed 상태를 구분한다" (`docs/specs/features.md`).
 * `projects.status` (`packages/storage/src/rows.ts`'s `ProjectStatusSchema`)
 * is the DB's source of truth — this only maps that closed set to the
 * label/badge variant `ProjectCard` renders. Pure so it's testable without a
 * DOM or a database (`tests/project-status.test.ts`).
 */
export type ProjectStatusPresentation = {
  label: string
  badgeVariant: "default" | "secondary" | "destructive"
}

export function presentProjectStatus(
  status: ProjectStatus
): ProjectStatusPresentation {
  switch (status) {
    case "draft":
      return { label: "초안", badgeVariant: "secondary" }
    case "ready":
      return { label: "준비 완료", badgeVariant: "default" }
    case "failed":
      return { label: "생성 실패", badgeVariant: "destructive" }
  }
}
