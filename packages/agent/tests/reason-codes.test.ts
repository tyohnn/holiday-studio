import { describe, expect, it } from "vitest"
import type { ReasonCode } from "@previz/scene-graph"
import { toAgentFailure } from "../src/reason-codes"

const ALL_REASON_CODES: ReasonCode[] = [
  "structured_output_failed",
  "validation_failed",
  "unsupported_action",
  "dangling_reference",
  "ambiguous_revision",
  "out_of_scope",
]

describe("toAgentFailure", () => {
  it("F-PS-002 · 운영 reason code와 사용자 문구를 분리한다 — every reason code has a distinct, non-empty Korean user message", () => {
    const messages = new Set<string>()
    for (const reasonCode of ALL_REASON_CODES) {
      const failure = toAgentFailure(reasonCode, "operator detail")
      expect(failure.reasonCode).toBe(reasonCode)
      expect(failure.operatorMessage).toBe("operator detail")
      expect(failure.userMessage.length).toBeGreaterThan(0)
      // Operator detail must never leak into the user-facing sentence — the
      // two channels are for different audiences (F-PS-002 acceptance criterion).
      expect(failure.userMessage).not.toContain("operator detail")
      messages.add(failure.userMessage)
    }
    expect(messages.size).toBe(ALL_REASON_CODES.length)
  })

  it("US-PS-004/005 · 무응답 금지 — every reason code resolves to a message, none silently fall through to an empty string", () => {
    for (const reasonCode of ALL_REASON_CODES) {
      const failure = toAgentFailure(reasonCode, "x")
      expect(failure.userMessage.trim().length).toBeGreaterThan(0)
    }
  })

  it("01-scene-graph §6 · unsupported_action explains the 5 supported actions to the user", () => {
    const failure = toAgentFailure("unsupported_action", "model emitted an unsupported action")
    expect(failure.userMessage).toContain("가만히 있기")
    expect(failure.userMessage).toContain("걷기")
    expect(failure.userMessage).toContain("바라보기")
    expect(failure.userMessage).toContain("가리키기")
    expect(failure.userMessage).toContain("앉기")
  })

  it("F-PS-005 · revise_scene decline · prefers a usable userMessageOverride over the canned message", () => {
    const failure = toAgentFailure(
      "out_of_scope",
      "operator detail",
      undefined,
      "지금 버전에서는 사운드를 추가할 수 없어요."
    )
    expect(failure.userMessage).toBe("지금 버전에서는 사운드를 추가할 수 없어요.")
  })

  it("F-PS-005 · revise_scene decline · falls back to the canned message when userMessageOverride is whitespace-only or absent", () => {
    const whitespaceOnly = toAgentFailure("out_of_scope", "operator detail", undefined, "   ")
    const missing = toAgentFailure("out_of_scope", "operator detail")
    const canned = toAgentFailure("out_of_scope", "operator detail").userMessage
    expect(whitespaceOnly.userMessage).toBe(canned)
    expect(missing.userMessage).toBe(canned)
  })

  it("F-PS-002 인수 조건 · attaches ValidationIssue[] when provided, and omits it (not an empty array) when absent", () => {
    const withIssues = toAgentFailure("validation_failed", "x", [
      { code: "validation_failed", invariant: "I-6", path: ["shots", 0], message: "bad" },
    ])
    expect(withIssues.issues).toHaveLength(1)

    const withoutIssues = toAgentFailure("dangling_reference", "x")
    expect(withoutIssues.issues).toBeUndefined()

    const withEmptyIssues = toAgentFailure("validation_failed", "x", [])
    expect(withEmptyIssues.issues).toBeUndefined()
  })
})
