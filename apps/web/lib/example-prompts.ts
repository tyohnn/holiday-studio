/**
 * Representative Compose prompts shown as clickable chips on Home / Compose.
 *
 * Text is copied verbatim from `docs/architecture/02-representative-prompts.md`
 * (P-01, P-02, P-04, P-05) — the same fixed set used as the scene-graph
 * prompt-harness release gate. Do not edit the prompt text here without
 * updating that document too.
 */
export type ExamplePrompt = {
  id: "P-01" | "P-02" | "P-04" | "P-05"
  /** Short chip label shown in the UI. */
  label: string
  /** Full prompt text inserted into the composer textarea on click. */
  text: string
}

export const EXAMPLE_PROMPTS: ExamplePrompt[] = [
  {
    id: "P-01",
    label: "비 오는 골목의 마주침",
    text: "비 오는 골목, 빨간 코트를 입은 여자와 파란 우산을 든 남자가 마주친다. 긴장감. 8초.",
  },
  {
    id: "P-02",
    label: "옥상에서 도시를 내려다보다",
    text: "옥상에서 한 사람이 난간에 기대 도시를 내려다본다. 쓸쓸함. 6초.",
  },
  {
    id: "P-04",
    label: "복도에서 다가오는 두 사람",
    text: "두 사람이 복도 양 끝에서 서로를 향해 걸어온다. 와이드에서 시작해 클로즈업으로. 12초.",
  },
  {
    id: "P-05",
    label: "상자를 가리키다",
    text: "남자가 테이블 위 상자를 가리키고, 여자가 그쪽을 본다. 7초.",
  },
]

/** Used as the "여기 이렇게 써보세요" example inside the empty-input validation message. */
export const EMPTY_INPUT_EXAMPLE = EXAMPLE_PROMPTS[0]!.text
