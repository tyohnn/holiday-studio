import { Skeleton } from "@workspace/ui/components/skeleton"

const SKELETON_CARD_COUNT = 8

// PG-PS-003 "로딩: 스켈레톤" — shown by Next's file-convention Suspense
// boundary while `WorksPage`'s `listProjects` call is in flight.
export default function WorksLoading() {
  return (
    <main className="flex min-h-svh flex-col">
      <header className="flex items-center justify-between border-b border-border px-4 py-3 sm:px-6">
        <h1 className="text-sm font-medium">My Works</h1>
      </header>

      <ul
        aria-label="프로젝트 목록을 불러오는 중"
        className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-3 sm:p-6 lg:grid-cols-4"
      >
        {Array.from({ length: SKELETON_CARD_COUNT }).map((_, index) => (
          <li key={index} className="flex flex-col gap-2">
            <Skeleton className="aspect-9/16 w-full rounded-3xl" />
            <Skeleton className="h-3 w-2/3" />
            <Skeleton className="h-3 w-1/3" />
          </li>
        ))}
      </ul>
    </main>
  )
}
