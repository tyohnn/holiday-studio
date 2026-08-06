"use client"

/**
 * Agent Chat (PG-PS-002 tab 22). Real UI shell only, per this milestone's
 * scope: a message list, a streaming-ready input, and a disabled send state
 * that explains *why* it's disabled — not an invented API route or a faked
 * agent response.
 *
 * TODO(F-PS-002/F-PS-005): once the Scene Planning Agent (generation) and
 * Natural-language Revision agent exist, this becomes a real `useChat`
 * (`@ai-sdk/react`, already a dependency) client against a Studio-scoped
 * chat route — message list -> `messages` from `useChat`, input -> its
 * `sendMessage`, and the send button re-enables once a stream target
 * exists. Nothing in this file's layout should need to change; only the
 * "no agent connected yet" plumbing below gets replaced.
 */

import { useId, useState } from "react"
import { IconMessageChatbot, IconSend2 } from "@tabler/icons-react"
import { Button } from "@workspace/ui/components/button"
import { Textarea } from "@workspace/ui/components/textarea"
import { ScrollArea } from "@workspace/ui/components/scroll-area"

export function AgentChatPanel() {
  const [draft, setDraft] = useState("")
  const helpTextId = useId()

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b border-border px-4 py-3">
        <h2 className="font-heading text-sm font-medium">Agent Chat</h2>
        <p className="text-xs text-muted-foreground">생성·수정 대화가 여기 쌓여요.</p>
      </div>

      <ScrollArea className="min-h-0 flex-1">
        <div className="flex h-full flex-col items-center justify-center gap-2 px-6 py-10 text-center">
          <div className="flex size-10 items-center justify-center rounded-2xl bg-muted">
            <IconMessageChatbot className="size-5 text-muted-foreground" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium">아직 대화가 없어요</p>
          <p className="text-xs text-muted-foreground">
            Scene Planning Agent가 연결되면 생성·수정 스트림이 이 자리에 나타나요.
          </p>
        </div>
      </ScrollArea>

      <form
        onSubmit={(event) => event.preventDefault()}
        className="flex flex-col gap-2 border-t border-border p-3"
      >
        <Textarea
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="예: 카메라를 조금 더 가까이 옮겨줘"
          aria-label="에이전트에게 수정 요청하기"
          aria-describedby={helpTextId}
          className="min-h-16 resize-none rounded-2xl text-sm"
        />
        <div className="flex items-center justify-between gap-2">
          <p id={helpTextId} className="text-xs text-muted-foreground">
            Scene Planning Agent 연결 준비 중이에요.
          </p>
          <Button type="submit" size="sm" disabled aria-disabled="true">
            <IconSend2 />
            보내기
          </Button>
        </div>
      </form>
    </div>
  )
}
