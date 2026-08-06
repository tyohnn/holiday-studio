"use client"

/**
 * F-PS-010 delete-with-confirmation. Owner scoping is enforced server-side
 * by `deleteProjectAction` (`@/app/works/actions`) via
 * `ProjectStore.getProject` — this dialog only supplies the UI confirmation
 * step ("삭제 전 확인" — US-PS-010's AC). See that action's header for the
 * seam this currently ends at (no `ProjectStore.deleteProject` exists yet).
 */

import { useState, useTransition } from "react"
import { IconTrash } from "@tabler/icons-react"
import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog"

import { deleteProjectAction } from "@/app/works/actions"

export type DeleteProjectDialogProps = {
  projectId: string
  projectTitle: string
}

export function DeleteProjectDialog({
  projectId,
  projectTitle,
}: DeleteProjectDialogProps) {
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  function handleConfirm() {
    setError(null)
    startTransition(async () => {
      const result = await deleteProjectAction(projectId)
      if (result.ok) {
        setOpen(false)
        return
      }
      setError(result.message ?? "삭제하지 못했어요. 잠시 후 다시 시도해 주세요.")
    })
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) setError(null)
      }}
    >
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`${projectTitle} 삭제`}
          />
        }
      >
        <IconTrash />
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>“{projectTitle}” 삭제할까요?</DialogTitle>
          <DialogDescription>
            삭제하면 되돌릴 수 없어요. 저장된 모든 버전과 공유 링크가 함께
            사라져요.
          </DialogDescription>
        </DialogHeader>

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}

        <DialogFooter>
          <DialogClose render={<Button type="button" variant="outline" />}>
            취소
          </DialogClose>
          <Button
            type="button"
            variant="destructive"
            onClick={handleConfirm}
            disabled={pending}
          >
            {pending ? "삭제하는 중…" : "삭제"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
