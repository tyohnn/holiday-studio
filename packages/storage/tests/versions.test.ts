import { afterEach, beforeAll, describe, expect, it } from "vitest"

import {
  buildGeneratedVersion,
  buildRevisedVersion,
  freshSessionId,
  newVersionId,
} from "./support/fixtures"
import {
  deleteProjects,
  ensureStackReachable,
  rawClient,
  store,
} from "./support/store"

beforeAll(ensureStackReachable)

const createdProjectIds: string[] = []

afterEach(async () => {
  await deleteProjects(createdProjectIds)
  createdProjectIds.length = 0
})

async function createOwnedProject(ownerSessionId: string) {
  const result = await store.createProject({
    ownerSessionId,
    title: "버전 테스트 프로젝트",
    sourcePrompt: "비 오는 골목에서 두 사람이 마주친다.",
  })
  if (!result.ok) {
    throw new Error(`fixture setup failed: ${result.error.message}`)
  }
  createdProjectIds.push(result.value.project.id)
  return result.value.project
}

describe("appendVersion", () => {
  it("F-PS-007 · persists a generate-origin version starting at seq 1", async () => {
    const ownerSessionId = freshSessionId()
    const project = await createOwnedProject(ownerSessionId)
    const version = buildGeneratedVersion({ projectId: project.id })

    const result = await store.appendVersion(
      project.id,
      ownerSessionId,
      version
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.seq).toBe(1)
    expect(result.value.projectId).toBe(project.id)
    expect(result.value.origin).toEqual(version.origin)
    expect(result.value.graph).toEqual(version.graph)
  })

  it("F-PS-007 · 프로젝트 소유자만 [기록할 수 있다] — a second session cannot append a version to another session's project", async () => {
    const ownerSessionId = freshSessionId()
    const project = await createOwnedProject(ownerSessionId)
    const version = buildGeneratedVersion({ projectId: project.id })

    const attackerSessionId = freshSessionId()
    const result = await store.appendVersion(
      project.id,
      attackerSessionId,
      version
    )

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.kind).toBe("not_found")

    const ownersVersions = await store.listVersions(project.id, ownerSessionId)
    expect(ownersVersions.ok).toBe(true)
    if (ownersVersions.ok) expect(ownersVersions.value).toHaveLength(0)
  })

  it("F-PS-007 · 저장 실패가 현재 성공 버전을 손상시키지 않는다 — a seq conflict is rejected and existing versions are untouched", async () => {
    const ownerSessionId = freshSessionId()
    const project = await createOwnedProject(ownerSessionId)
    const v1 = buildGeneratedVersion({ projectId: project.id })
    const appended = await store.appendVersion(project.id, ownerSessionId, v1)
    expect(appended.ok).toBe(true)
    if (!appended.ok) return

    // A second, distinct version that (incorrectly) reuses seq 1 — the DB's
    // unique(project_id, seq) constraint must reject this.
    const conflicting = buildGeneratedVersion({ projectId: project.id })
    const result = await store.appendVersion(project.id, ownerSessionId, {
      ...conflicting,
      seq: 1,
    })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.kind).toBe("conflict")

    const versions = await store.listVersions(project.id, ownerSessionId)
    expect(versions.ok).toBe(true)
    if (!versions.ok) return
    expect(versions.value).toHaveLength(1)
    expect(versions.value[0]?.id).toBe(v1.id)
  })
})

/**
 * History immutability is enforced twice over, deliberately (see
 * supabase/migrations/20260806095858_*.sql):
 *
 *   1. `service_role` is granted no UPDATE privilege on `scene_versions`, so
 *      an update is refused before any trigger runs.
 *   2. The `reject_scene_version_mutation` trigger refuses it too.
 *
 * These assertions therefore check the *invariant* — the mutation does not
 * happen — rather than which layer said no. Pinning the message to the trigger
 * would make removing a privilege look like a regression.
 */
describe("append-only enforcement (privilege + trigger)", () => {
  const REJECTED = /append-only|permission denied/i

  it("F-PS-007 · 기존 version 불변 — UPDATE on scene_versions is rejected", async () => {
    const ownerSessionId = freshSessionId()
    const project = await createOwnedProject(ownerSessionId)
    const appended = await store.appendVersion(
      project.id,
      ownerSessionId,
      buildGeneratedVersion({ projectId: project.id })
    )
    expect(appended.ok).toBe(true)
    if (!appended.ok) return

    // ProjectStore deliberately has no "updateVersion" method — this
    // exercises the DB-level guarantee directly with the raw client, per
    // the task brief: "attempting to mutate a version fails".
    const { error } = await rawClient
      .from("scene_versions")
      .update({ clamp_reports: [] })
      .eq("id", appended.value.id)

    expect(error).not.toBeNull()
    expect(error?.message).toMatch(REJECTED)
  })

  it("F-PS-007 · 기존 version 불변 — DELETE on scene_versions is rejected", async () => {
    const ownerSessionId = freshSessionId()
    const project = await createOwnedProject(ownerSessionId)
    const appended = await store.appendVersion(
      project.id,
      ownerSessionId,
      buildGeneratedVersion({ projectId: project.id })
    )
    expect(appended.ok).toBe(true)
    if (!appended.ok) return

    const { error } = await rawClient
      .from("scene_versions")
      .delete()
      .eq("id", appended.value.id)

    expect(error).not.toBeNull()
    expect(error?.message).toMatch(REJECTED)
  })
})

describe("listVersions", () => {
  it("F-PS-007 · returns full history ordered by seq ascending", async () => {
    const ownerSessionId = freshSessionId()
    const project = await createOwnedProject(ownerSessionId)

    const appended1 = await store.appendVersion(
      project.id,
      ownerSessionId,
      buildGeneratedVersion({ projectId: project.id })
    )
    expect(appended1.ok).toBe(true)
    if (!appended1.ok) return

    const appended2 = await store.appendVersion(
      project.id,
      ownerSessionId,
      buildRevisedVersion({
        projectId: project.id,
        history: [appended1.value],
        graph: appended1.value.graph,
      })
    )
    expect(appended2.ok).toBe(true)

    const result = await store.listVersions(project.id, ownerSessionId)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.map((v) => v.seq)).toEqual([1, 2])
    expect(result.value.map((v) => v.id)).toEqual([
      appended1.value.id,
      appended2.ok ? appended2.value.id : undefined,
    ])
  })

  it("F-PS-007 · a second session cannot read another session's version history", async () => {
    const ownerSessionId = freshSessionId()
    const project = await createOwnedProject(ownerSessionId)
    await store.appendVersion(
      project.id,
      ownerSessionId,
      buildGeneratedVersion({ projectId: project.id })
    )

    const result = await store.listVersions(project.id, freshSessionId())
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.kind).toBe("not_found")
  })
})

describe("restoreVersion", () => {
  async function setUpTwoVersions(ownerSessionId: string) {
    const project = await createOwnedProject(ownerSessionId)
    const appended1Result = await store.appendVersion(
      project.id,
      ownerSessionId,
      buildGeneratedVersion({ projectId: project.id })
    )
    if (!appended1Result.ok) {
      throw new Error(`fixture setup failed: ${appended1Result.error.message}`)
    }
    const appended2Result = await store.appendVersion(
      project.id,
      ownerSessionId,
      buildRevisedVersion({
        projectId: project.id,
        history: [appended1Result.value],
        graph: appended1Result.value.graph,
      })
    )
    if (!appended2Result.ok) {
      throw new Error(`fixture setup failed: ${appended2Result.error.message}`)
    }
    return { project, v1: appended1Result.value, v2: appended2Result.value }
  }

  it("F-PS-007 · 직전 버전을 복원하고 다시 재생할 수 있다 — restores an older graph as a brand-new latest version (actor ids preserved)", async () => {
    const ownerSessionId = freshSessionId()
    const { project, v1 } = await setUpTwoVersions(ownerSessionId)

    const restored = await store.restoreVersion({
      projectId: project.id,
      ownerSessionId,
      versionId: v1.id,
      newVersionId: newVersionId(),
      createdAt: new Date().toISOString(),
    })

    expect(restored.ok).toBe(true)
    if (!restored.ok) return
    expect(restored.value.seq).toBe(3)
    expect(restored.value.origin).toEqual({
      kind: "restore",
      fromVersionId: v1.id,
    })
    expect(restored.value.graph).toEqual(v1.graph)
    expect(restored.value.graph.actors.map((a) => a.id)).toEqual(
      v1.graph.actors.map((a) => a.id)
    )
  })

  it("F-PS-007 · 복원이 기존 이력을 삭제하지 않는다 — restore does not remove prior history entries", async () => {
    const ownerSessionId = freshSessionId()
    const { project, v1, v2 } = await setUpTwoVersions(ownerSessionId)

    const restored = await store.restoreVersion({
      projectId: project.id,
      ownerSessionId,
      versionId: v1.id,
      newVersionId: newVersionId(),
      createdAt: new Date().toISOString(),
    })
    expect(restored.ok).toBe(true)
    if (!restored.ok) return

    const history = await store.listVersions(project.id, ownerSessionId)
    expect(history.ok).toBe(true)
    if (!history.ok) return
    expect(history.value.map((v) => v.id)).toEqual([
      v1.id,
      v2.id,
      restored.value.id,
    ])
    expect(history.value.map((v) => v.seq)).toEqual([1, 2, 3])
  })

  it("F-PS-007 · 프로젝트 소유자만 복원 — a second session cannot restore another session's version", async () => {
    const ownerSessionId = freshSessionId()
    const { project, v1 } = await setUpTwoVersions(ownerSessionId)

    const result = await store.restoreVersion({
      projectId: project.id,
      ownerSessionId: freshSessionId(),
      versionId: v1.id,
      newVersionId: newVersionId(),
      createdAt: new Date().toISOString(),
    })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.kind).toBe("not_found")
    if (result.error.kind !== "not_found") return
    expect(result.error.entity).toBe("project")

    const history = await store.listVersions(project.id, ownerSessionId)
    expect(history.ok).toBe(true)
    if (history.ok) expect(history.value).toHaveLength(2)
  })

  it("F-PS-007 · fails cleanly (not a throw) for an unknown versionId", async () => {
    const ownerSessionId = freshSessionId()
    const project = await createOwnedProject(ownerSessionId)

    const result = await store.restoreVersion({
      projectId: project.id,
      ownerSessionId,
      versionId: "00000000-0000-0000-0000-000000000000",
      newVersionId: "does-not-matter",
      createdAt: new Date().toISOString(),
    })

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.kind).toBe("not_found")
    if (result.error.kind !== "not_found") return
    expect(result.error.entity).toBe("scene_version")
  })
})

describe("row validation at the boundary", () => {
  it("scene_versions.graph failing @previz/scene-graph validate() surfaces as a typed invalid_row error, not a throw or an untyped object", async () => {
    const ownerSessionId = freshSessionId()
    const project = await createOwnedProject(ownerSessionId)

    // Bypass the store to insert a row the app itself could never produce
    // (graph is `{}` — fails SceneGraphSchema entirely) — simulates schema
    // drift / manual data corruption, which the store must still surface
    // safely rather than crash on.
    const { error: insertError } = await rawClient.from("scene_versions").insert({
      id: crypto.randomUUID(),
      project_id: project.id,
      seq: 1,
      graph: {},
      origin: { kind: "generate", prompt: "corrupt fixture" },
      clamp_reports: [],
    })
    expect(insertError).toBeNull()

    const result = await store.listVersions(project.id, ownerSessionId)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.kind).toBe("invalid_row")
    if (result.error.kind !== "invalid_row") return
    expect(result.error.entity).toBe("scene_version")
  })
})
