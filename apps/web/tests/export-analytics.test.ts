import { describe, expect, it } from "vitest"
import { toExportReasonCode } from "@/lib/studio/export-analytics"

/**
 * F-PS-011 `export_failed.properties.reason_code` — mapping
 * `@previz/previz-runtime/capture`'s `ExportFailureReason` onto the closed
 * `ExportReasonCode` enum. See `export-analytics.ts`'s header for the full
 * SCHEMA GAP writeup this asserts against.
 */
describe("F-PS-011 · toExportReasonCode", () => {
  it("encode-error maps to render_failed", () => {
    expect(toExportReasonCode("encode-error")).toBe("render_failed")
  })

  it("SCHEMA GAP · unsupported (no codec support) has no matching category — falls back to unknown", () => {
    expect(toExportReasonCode("unsupported")).toBe("unknown")
  })

  it("an unclassified/non-PrevizExportError failure falls back to unknown", () => {
    expect(toExportReasonCode("unknown")).toBe("unknown")
  })

  it("cancelled maps to unknown too — though call sites must never invoke this for a cancel (ExportReasonCode has no 'cancelled' value, and a user-initiated cancel is not a failure)", () => {
    expect(toExportReasonCode("cancelled")).toBe("unknown")
  })
})
