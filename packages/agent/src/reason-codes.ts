/**
 * Maps `@previz/scene-graph`'s `ReasonCode` to a Korean, user-facing
 * sentence — kept explicitly separate from the operator-facing reason code
 * and detail message (F-PS-002 acceptance criterion: "운영 reason code와
 * 사용자 문구를 분리한다", `01-scene-graph.md` §6).
 *
 * The table below mirrors §6 exactly: reason code -> what it means -> what
 * the user is told. `AgentFailure.reasonCode` is what telemetry/logs read;
 * `AgentFailure.userMessage` is what the chat surface renders. Never
 * conflate the two — a caller that only has `reasonCode` learns nothing a
 * user should see, and a caller that only has `userMessage` can't alert on
 * or aggregate failures.
 */

import { ACTION_VOCABULARY, type ReasonCode, type ValidationIssue } from "@previz/scene-graph"

export type AgentFailure = {
  reasonCode: ReasonCode
  /** Operator-facing detail (logs/telemetry). Never shown to the end user. */
  operatorMessage: string
  /** Korean, user-facing sentence (01-scene-graph.md §6). */
  userMessage: string
  /** Present only for `validation_failed` (the raw issues fed back into the repair pass, or left over after repair). */
  issues?: ValidationIssue[]
}

/** Korean labels for the 5-action vocabulary (I-9), used in the `unsupported_action` message. */
const ACTION_LABELS_KO: Record<(typeof ACTION_VOCABULARY)[number], string> = {
  idle: "가만히 있기",
  walk: "걷기",
  look_at: "바라보기",
  point: "가리키기",
  sit: "앉기",
}

const SUPPORTED_ACTIONS_KO = ACTION_VOCABULARY.map((a) => ACTION_LABELS_KO[a]).join(", ")

/**
 * User-facing Korean sentence per reason code (01-scene-graph.md §6's "사용자에게" column).
 * Kept as a lookup table (not embedded in call sites) so the wording only lives in one place.
 */
const USER_MESSAGES: Record<ReasonCode, string> = {
  structured_output_failed: "장면을 만드는 데 실패했어요. 다시 시도해 주세요.",
  validation_failed:
    "만든 장면이 규칙을 통과하지 못했어요. 어떤 부분을 바꾸고 싶은지 조금 더 구체적으로 다시 말씀해 주시겠어요?",
  unsupported_action: `요청하신 동작은 아직 지원하지 않아요. 지금 지원하는 동작은 ${SUPPORTED_ACTIONS_KO}뿐이에요. 가장 가까운 동작으로 다시 시도해 보시겠어요?`,
  dangling_reference: "존재하지 않는 배우나 소품을 가리키고 있어요. 실제로 있는 대상으로 다시 말씀해 주세요.",
  ambiguous_revision: "어떤 부분을 바꿔야 할지 명확하지 않아요. 조금 더 구체적으로 말씀해 주시겠어요?",
  out_of_scope: "지금 버전에서는 지원하지 않는 요청이에요 (예: 사운드, 4번째 샷 등).",
}

/**
 * Builds an `AgentFailure` from a reason code + operator detail. This is
 * the single place that attaches the Korean user message to a reason code
 * — every failure path in `plan-scene.ts`/`revise-scene.ts` goes through
 * here so no path can accidentally return a reason code with no matching
 * user sentence (US-PS-004/005: "무응답 금지").
 *
 * `userMessageOverride` exists for `revise_scene`'s `decline` outcome
 * (`04-agent.md` §2): when the *model itself* explains why it's declining
 * (e.g. "사운드는 아직 지원하지 않아요, 카메라나 배우 동작을 조정해 볼까요?"),
 * that explanation is specific to the user's actual request in a way the
 * generic canned sentence below can't be — the model can name the concrete
 * thing it can't do and, when relevant, suggest an alternative, exactly what
 * `04-agent.md` §6 asks for ("되묻거나, 적용한 해석을 명시한다" /
 * "가장 가까운 해석을 제안한다"). So the override is preferred *when
 * usable* (non-empty after trimming — `z.string().min(1)` alone doesn't
 * rule out a whitespace-only string). If the model returns nothing usable,
 * this falls back to the canned message so `userMessage` is never empty
 * (US-PS-004/005) and every reason code still has a guaranteed, reviewed
 * Korean sentence behind it.
 */
export function toAgentFailure(
  reasonCode: ReasonCode,
  operatorMessage: string,
  issues?: ValidationIssue[],
  userMessageOverride?: string
): AgentFailure {
  const trimmedOverride = userMessageOverride?.trim()
  return {
    reasonCode,
    operatorMessage,
    userMessage: trimmedOverride && trimmedOverride.length > 0 ? trimmedOverride : USER_MESSAGES[reasonCode],
    ...(issues && issues.length > 0 ? { issues } : {}),
  }
}
