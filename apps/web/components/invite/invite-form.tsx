"use client"

import { useActionState, useId } from "react"
import { IconAlertTriangle, IconKey } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import { Alert, AlertTitle } from "@workspace/ui/components/alert"

import { submitInviteCode } from "@/app/invite/actions"
import { inviteInitialState } from "@/lib/invite-state"

export function InviteForm() {
  const [state, formAction, isPending] = useActionState(
    submitInviteCode,
    inviteInitialState
  )
  const errorId = useId()
  const hasError = state.status === "error"

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <Input
        name="code"
        placeholder="초대 코드"
        aria-label="초대 코드"
        aria-invalid={hasError}
        aria-describedby={hasError ? errorId : undefined}
        autoFocus
        autoComplete="off"
        className="rounded-2xl"
      />

      {hasError && (
        <Alert id={errorId} variant="destructive">
          <IconAlertTriangle />
          <AlertTitle>{state.message}</AlertTitle>
        </Alert>
      )}

      <Button type="submit" size="lg" disabled={isPending} className="w-full">
        <IconKey />
        {isPending ? "확인 중…" : "입장하기"}
      </Button>
    </form>
  )
}
