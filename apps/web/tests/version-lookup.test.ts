import { describe, expect, it, vi } from "vitest"
import type { ProjectStore } from "@previz/storage"
import { findVersionSeq } from "@/lib/studio/version-lookup"

/**
 * `findVersionSeq` — the best-effort `versionId -> seq` lookup shared by
 * `restoreVersionAction`/`createShareAction`/the export-analytics Server
 * Actions (F-PS-011), all of which only ever get a `versionId` string and
 * need `scene_versions.seq` for an analytics property.
 */
function fakeStore(overrides: Partial<ProjectStore>): ProjectStore {
  return overrides as ProjectStore
}

describe("F-PS-011 · findVersionSeq", () => {
  it("resolves the seq of the matching version", async () => {
    const store = fakeStore({
      listVersions: vi.fn().mockResolvedValue({
        ok: true,
        value: [
          { id: "v1", seq: 1 },
          { id: "v2", seq: 2 },
        ],
      }),
    })

    expect(await findVersionSeq(store, "project-1", "session-1", "v2")).toBe(2)
  })

  it("returns null when no version matches the id", async () => {
    const store = fakeStore({
      listVersions: vi.fn().mockResolvedValue({ ok: true, value: [{ id: "v1", seq: 1 }] }),
    })

    expect(await findVersionSeq(store, "project-1", "session-1", "does-not-exist")).toBeNull()
  })

  it("returns null (not a throw) when listVersions itself fails", async () => {
    const store = fakeStore({
      listVersions: vi.fn().mockResolvedValue({
        ok: false,
        error: { kind: "not_found", entity: "project", id: "project-1", message: "no project" },
      }),
    })

    expect(await findVersionSeq(store, "project-1", "session-1", "v1")).toBeNull()
  })
})
