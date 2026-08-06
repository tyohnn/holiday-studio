import { describe, expect, it } from "vitest"
import { alleyEncounter } from "@previz/scene-graph/fixtures"
import type { ResolvedShare, StorageResult } from "@previz/storage"

import { resolveShareViewState } from "@/lib/share/token-state"

function makeResolvedShare(): ResolvedShare {
  return {
    project: { id: "project-1", title: "골목에서 마주친 인사" },
    version: {
      id: "version-1",
      projectId: "project-1",
      seq: 1,
      graph: alleyEncounter,
      origin: { kind: "generate", prompt: "some private prompt text" },
      clampReports: [],
      createdAt: "2026-08-06T00:00:00.000Z",
    },
  }
}

describe("F-PS-009 · resolveShareViewState", () => {
  it("F-PS-009 · a resolved (live) token is active", () => {
    const result: StorageResult<ResolvedShare | null> = { ok: true, value: makeResolvedShare() }
    expect(resolveShareViewState(result)).toEqual({ kind: "active", share: makeResolvedShare() })
  })

  it("F-PS-009 · resolveShare returning null (unknown or revoked token) is invalid — same as any other unresolvable token, per resolveShare's own contract that visitors must not distinguish the two", () => {
    const result: StorageResult<ResolvedShare | null> = { ok: true, value: null }
    expect(resolveShareViewState(result)).toEqual({ kind: "invalid" })
  })

  it("F-PS-009 · a storage error (e.g. a dangling project/version row) also collapses to invalid, never a distinct message that could leak the failure mode", () => {
    const result: StorageResult<ResolvedShare | null> = {
      ok: false,
      error: { kind: "not_found", entity: "project", id: "project-1", message: "gone" },
    }
    expect(resolveShareViewState(result)).toEqual({ kind: "invalid" })
  })
})
