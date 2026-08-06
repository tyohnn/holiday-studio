import { InviteForm } from "@/components/invite/invite-form"

// Closed-alpha invite gate (D-01). Only ever reached when
// `PREVIZ_INVITE_CODE` is set — `proxy.ts` redirects here for any request
// without a valid `ps_invite_ok` cookie, and never redirects here at all
// when the env var is unset (dev default).
export default function InvitePage() {
  return (
    <main className="flex min-h-svh items-center justify-center px-4 py-16 sm:px-6">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex flex-col gap-2">
          <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Previz Studio · Closed Alpha
          </span>
          <h1 className="font-heading text-2xl font-medium text-balance">
            초대 코드를 입력해 주세요
          </h1>
          <p className="text-pretty text-sm text-muted-foreground">
            지금은 초대받은 분들만 사용할 수 있어요.
          </p>
        </div>

        <InviteForm />
      </div>
    </main>
  )
}
