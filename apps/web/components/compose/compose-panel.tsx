"use client"

import { useActionState, useId, useRef, useState } from "react"
import { IconAlertTriangle, IconSparkles } from "@tabler/icons-react"

import { Button } from "@workspace/ui/components/button"
import { Textarea } from "@workspace/ui/components/textarea"
import {
  Alert,
  AlertDescription,
  AlertTitle,
} from "@workspace/ui/components/alert"

import { createProjectFromPrompt } from "@/app/actions"
import { ConstraintsStrip } from "@/components/compose/constraints-strip"
import { PromptChip } from "@/components/compose/prompt-chip"
import { composeInitialState } from "@/lib/compose-state"
import { EXAMPLE_PROMPTS } from "@/lib/example-prompts"

export function ComposePanel() {
  const [state, formAction, isPending] = useActionState(
    createProjectFromPrompt,
    composeInitialState
  )
  const [value, setValue] = useState("")
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const errorId = useId()
  const hasError = state.status === "error"

  function fillPrompt(text: string) {
    setValue(text)
    // Move focus to the textarea and put the caret at the end so the user
    // can immediately keep typing or submit.
    const el = textareaRef.current
    if (el) {
      el.focus()
      requestAnimationFrame(() => {
        el.selectionStart = el.selectionEnd = el.value.length
      })
    }
  }

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <Textarea
          ref={textareaRef}
          id="compose-prompt"
          name="prompt"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            // G-9a: without the `isPending` guard, a keyboard user holding
            // ⌘/Ctrl and pressing Enter twice in quick succession (or just
            // out of habit, waiting for something to visibly happen) could
            // call `requestSubmit()` a second time before React re-renders
            // the submit button as `disabled` — starting a second
            // `createProjectFromPrompt` run even though the button itself
            // was never clickable twice. The button's own `disabled`
            // attribute already prevents a second *pointer* submit; this
            // mirrors that same guard for the keyboard shortcut.
            if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && !isPending) {
              event.currentTarget.form?.requestSubmit()
            }
          }}
          placeholder="예: 비 오는 골목, 빨간 코트를 입은 여자와 파란 우산을 든 남자가 마주친다. 긴장감. 8초."
          aria-label="장면 설명"
          aria-invalid={hasError}
          aria-describedby={hasError ? errorId : undefined}
          autoFocus
          className="min-h-44 rounded-3xl p-5 text-base leading-relaxed motion-reduce:transition-none sm:text-lg"
        />
        <p className="px-1 text-xs text-muted-foreground">
          장소·인물·행동·분위기·길이를 한 문단으로 적어 주세요. (⌘/Ctrl + Enter로 바로 제출)
        </p>
      </div>

      {hasError && (
        <Alert id={errorId} variant="destructive">
          <IconAlertTriangle />
          <AlertTitle>{state.message}</AlertTitle>
          {state.example && (
            <AlertDescription>
              예시: “{state.example}”{" "}
              <button
                type="button"
                onClick={() => fillPrompt(state.example!)}
                className="font-medium underline underline-offset-2 hover:text-foreground"
              >
                이 예시 써보기
              </button>
            </AlertDescription>
          )}
        </Alert>
      )}

      <div className="flex flex-col gap-2">
        <span className="px-1 text-xs font-medium text-muted-foreground">
          예시로 시작하기
        </span>
        <div className="flex flex-wrap gap-2">
          {EXAMPLE_PROMPTS.map((prompt) => (
            <PromptChip
              key={prompt.id}
              label={prompt.label}
              onSelect={() => fillPrompt(prompt.text)}
            />
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-4 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
        <ConstraintsStrip />
        <Button
          type="submit"
          size="lg"
          disabled={isPending}
          className="w-full sm:w-auto"
        >
          <IconSparkles />
          {isPending ? "생성 준비 중…" : "생성하기"}
        </Button>
      </div>
    </form>
  )
}
