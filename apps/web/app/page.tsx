import { ComposePanel } from "@/components/compose/compose-panel"

// Home / Compose (IA-PS-010 / PG-PS-001) — docs/specs/ia-screens.md
//
// v0.1's entry screen is not a dashboard: a creator lands here, writes one
// paragraph describing a scene, and gets routed into Studio to watch it
// come to life. See docs/specs/features.md F-PS-001 and
// docs/specs/user-stories.md US-PS-001 for the acceptance criteria this
// screen implements.
export default function HomePage() {
  return (
    <main className="flex min-h-svh items-center justify-center px-4 py-16 sm:px-6">
      <div className="flex w-full max-w-2xl flex-col gap-8">
        <div className="flex flex-col gap-3">
          <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Previz Studio · Closed Alpha
          </span>
          <h1 className="font-heading text-3xl font-medium text-balance sm:text-4xl">
            어떤 장면을 만들고 싶나요?
          </h1>
          <p className="text-pretty text-muted-foreground">
            장소·인물·행동·분위기를 한 문단으로 적어 보세요. 에이전트가 바로
            움직이는 previz를 만들기 시작해요.
          </p>
        </div>

        <ComposePanel />
      </div>
    </main>
  )
}
