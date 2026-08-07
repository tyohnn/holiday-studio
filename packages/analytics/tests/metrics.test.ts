import { describe, expect, it } from "vitest"

import {
  exportOrShareConversionRate,
  filterByEnvironment,
  findDuplicateEventIds,
  firstPreviewLatency,
  multiRevisionShare,
  percentile,
  promptToPreviewSuccessRate,
  reasonCodeBreakdown,
  revisionSuccessRate,
} from "../src/metrics"
import {
  composeSubmitted,
  exportFailed,
  exportSucceeded,
  firstPreviewReady,
  freshProjectId,
  revisionFailed,
  revisionRequested,
  revisionSucceeded,
  sceneGenerationStarted,
  shareCreated,
} from "./support/fixtures"

describe("percentile", () => {
  it("F-PS-011 · nearest-rank over 5 ascending values — hand-computed answer", () => {
    const values = [10, 20, 30, 40, 50]
    expect(percentile(values, 50)).toBe(30) // rank = ceil(0.5*5) = 3 -> values[2]
    expect(percentile(values, 95)).toBe(50) // rank = ceil(0.95*5) = 5 -> values[4]
  })

  it("F-PS-011 · single-sample edge — every percentile is that sample", () => {
    expect(percentile([100], 50)).toBe(100)
    expect(percentile([100], 95)).toBe(100)
  })

  it("throws on an empty array (callers must guard — see firstPreviewLatency)", () => {
    expect(() => percentile([], 50)).toThrow()
  })
})

describe("firstPreviewLatency", () => {
  it("F-PS-011 · REL-PS-001 P50/P95 gate — hand-computed answer over 5 samples", () => {
    const elapsedValues = [90_000, 30_000, 60_000, 120_000, 45_000]
    const events = elapsedValues.map((elapsed_ms) =>
      firstPreviewReady({ properties: { elapsed_ms } })
    )

    const result = firstPreviewLatency(events)

    expect(result.sampleSize).toBe(5)
    expect(result.p50).toBe(60_000) // sorted: 30k,45k,60k,90k,120k -> rank 3 -> 60k
    expect(result.p95).toBe(120_000) // rank 5 -> 120k
  })

  it("F-PS-011 · empty input — null, not NaN or 0, so 'no data' is never mistaken for a real measurement", () => {
    expect(firstPreviewLatency([])).toEqual({ p50: null, p95: null, sampleSize: 0 })
  })

  it("F-PS-011 · single-sample edge", () => {
    const events = [firstPreviewReady({ properties: { elapsed_ms: 42_000 } })]
    expect(firstPreviewLatency(events)).toEqual({
      p50: 42_000,
      p95: 42_000,
      sampleSize: 1,
    })
  })

  it("ignores events of other names", () => {
    const events = [composeSubmitted(), firstPreviewReady({ properties: { elapsed_ms: 1_000 } })]
    expect(firstPreviewLatency(events).sampleSize).toBe(1)
  })
})

describe("promptToPreviewSuccessRate", () => {
  it("F-PS-011 · 핵심 funnel을 cohort로 계산할 수 있다 — 생성 시작 대비 첫 재생, hand-computed", () => {
    const projectA = freshProjectId()
    const projectB = freshProjectId()
    const projectC = freshProjectId()

    const events = [
      sceneGenerationStarted({ project_id: projectA }),
      firstPreviewReady({ project_id: projectA }),
      sceneGenerationStarted({ project_id: projectB }),
      firstPreviewReady({ project_id: projectB }),
      sceneGenerationStarted({ project_id: projectC }), // never reaches first_preview_ready
    ]

    expect(promptToPreviewSuccessRate(events)).toEqual({
      rate: 2 / 3,
      numerator: 2,
      denominator: 3,
    })
  })

  it("F-PS-002 repair pass — two scene_generation_started events for one project count once in the denominator", () => {
    const projectA = freshProjectId()
    const events = [
      sceneGenerationStarted({ project_id: projectA, properties: { attempt: 1 } }),
      sceneGenerationStarted({ project_id: projectA, properties: { attempt: 2 } }),
      firstPreviewReady({ project_id: projectA }),
    ]

    expect(promptToPreviewSuccessRate(events)).toEqual({
      rate: 1,
      numerator: 1,
      denominator: 1,
    })
  })

  it("F-PS-011 · empty input — null rate, not division by zero", () => {
    expect(promptToPreviewSuccessRate([])).toEqual({ rate: null, numerator: 0, denominator: 0 })
  })
})

describe("revisionSuccessRate", () => {
  it("F-PS-005 · patch 성공률 80% 이상을 측정할 수 있다 — hand-computed 4/5", () => {
    const events = [
      revisionRequested(),
      revisionRequested(),
      revisionRequested(),
      revisionRequested(),
      revisionRequested(),
      revisionSucceeded(),
      revisionSucceeded(),
      revisionSucceeded(),
      revisionSucceeded(),
      revisionFailed(),
    ]

    expect(revisionSuccessRate(events)).toEqual({ rate: 0.8, numerator: 4, denominator: 5 })
  })

  it("F-PS-011 · empty input — null rate", () => {
    expect(revisionSuccessRate([])).toEqual({ rate: null, numerator: 0, denominator: 0 })
  })
})

describe("multiRevisionShare", () => {
  it("REL-PS-001 Go 기준 · 생성 사용자 50% 이상이 수정 2회 수행 — hand-computed 1/3", () => {
    const projectA = freshProjectId()
    const projectB = freshProjectId()
    const projectC = freshProjectId()

    const events = [
      firstPreviewReady({ project_id: projectA }),
      firstPreviewReady({ project_id: projectB }),
      firstPreviewReady({ project_id: projectC }),
      revisionSucceeded({ project_id: projectA }),
      revisionSucceeded({ project_id: projectA }), // A: 2 successes -> qualifies
      revisionSucceeded({ project_id: projectB }), // B: 1 success -> does not qualify
      // C: 0 successes -> does not qualify
    ]

    expect(multiRevisionShare(events)).toEqual({ rate: 1 / 3, numerator: 1, denominator: 3 })
  })

  it("2 requests but only 1 success does not count toward the numerator", () => {
    const projectA = freshProjectId()
    const events = [
      firstPreviewReady({ project_id: projectA }),
      revisionRequested({ project_id: projectA }),
      revisionRequested({ project_id: projectA }),
      revisionSucceeded({ project_id: projectA }),
      revisionFailed({ project_id: projectA }),
    ]

    expect(multiRevisionShare(events)).toEqual({ rate: 0, numerator: 0, denominator: 1 })
  })

  it("F-PS-011 · empty cohort — null rate", () => {
    expect(multiRevisionShare([])).toEqual({ rate: null, numerator: 0, denominator: 0 })
  })
})

describe("exportOrShareConversionRate", () => {
  it("REL-PS-001 Go 기준 · 생성 사용자 40% 이상이 export 또는 share 실행 — hand-computed 2/3", () => {
    const projectA = freshProjectId()
    const projectB = freshProjectId()
    const projectC = freshProjectId()

    const events = [
      firstPreviewReady({ project_id: projectA }),
      firstPreviewReady({ project_id: projectB }),
      firstPreviewReady({ project_id: projectC }),
      exportSucceeded({ project_id: projectA }),
      shareCreated({ project_id: projectB }),
      // C: neither
    ]

    expect(exportOrShareConversionRate(events)).toEqual({
      rate: 2 / 3,
      numerator: 2,
      denominator: 3,
    })
  })

  it("an export_started (attempt) with no export_succeeded does not count as a conversion", () => {
    const projectA = freshProjectId()
    const events = [firstPreviewReady({ project_id: projectA })]

    expect(exportOrShareConversionRate(events)).toEqual({ rate: 0, numerator: 0, denominator: 1 })
  })

  it("F-PS-011 · empty cohort — null rate", () => {
    expect(exportOrShareConversionRate([])).toEqual({ rate: null, numerator: 0, denominator: 0 })
  })
})

describe("reasonCodeBreakdown", () => {
  it("F-PS-011 · 생성·수정 실패 단계를 reason code로 분류한다 — revision_failed counts by code", () => {
    const events = [
      revisionFailed({ properties: { reason_code: "ambiguous_revision" } }),
      revisionFailed({ properties: { reason_code: "ambiguous_revision" } }),
      revisionFailed({ properties: { reason_code: "dangling_reference" } }),
      revisionFailed({ properties: { reason_code: "timeout" } }),
    ]

    expect(reasonCodeBreakdown(events, "revision_failed")).toEqual({
      ambiguous_revision: 2,
      dangling_reference: 1,
      timeout: 1,
    })
  })

  it("F-PS-011 · classifies export_failed independently of revision_failed", () => {
    const events = [
      revisionFailed({ properties: { reason_code: "timeout" } }),
      exportFailed({ properties: { reason_code: "render_failed" } }),
      exportFailed({ properties: { reason_code: "render_failed" } }),
      exportFailed({ properties: { reason_code: "timeout" } }),
    ]

    expect(reasonCodeBreakdown(events, "export_failed")).toEqual({
      render_failed: 2,
      timeout: 1,
    })
  })

  it("returns an empty breakdown when there are no failures of that kind", () => {
    expect(reasonCodeBreakdown([composeSubmitted()], "revision_failed")).toEqual({})
  })
})

describe("filterByEnvironment", () => {
  it("F-PS-011 · 개발·테스트 이벤트를 운영 지표에서 분리한다", () => {
    const events = [
      composeSubmitted({ environment: "production" }),
      composeSubmitted({ environment: "development" }),
      composeSubmitted({ environment: "test" }),
      composeSubmitted({ environment: "production" }),
    ]

    const production = filterByEnvironment(events, "production")

    expect(production).toHaveLength(2)
    expect(production.every((event) => event.environment === "production")).toBe(true)
  })
})

describe("findDuplicateEventIds", () => {
  it("F-PS-011 · 중복 이벤트를 식별할 수 있다 — flags an event_id resent by a retry", () => {
    const retried = composeSubmitted()
    const events = [retried, composeSubmitted(), { ...retried, occurred_at: "2026-08-07T00:00:05.000Z" }]

    expect(findDuplicateEventIds(events)).toEqual([retried.event_id])
  })

  it("returns an empty array when every event_id is unique", () => {
    const events = [composeSubmitted(), composeSubmitted(), composeSubmitted()]
    expect(findDuplicateEventIds(events)).toEqual([])
  })
})
