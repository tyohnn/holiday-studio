import { afterEach, beforeAll, describe, expect, it } from "vitest"

import type { ProjectStatus } from "../src/types"
import { buildGeneratedVersion, freshSessionId } from "./support/fixtures"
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

async function createTestProject(overrides?: {
  ownerSessionId?: string
  title?: string
  sourcePrompt?: string
}) {
  const result = await store.createProject({
    ownerSessionId: overrides?.ownerSessionId ?? freshSessionId(),
    title: overrides?.title ?? "테스트 프로젝트",
    sourcePrompt: overrides?.sourcePrompt ?? "비 오는 골목에서 두 사람이 마주친다.",
  })
  if (!result.ok) throw new Error(`fixture setup failed: ${result.error.message}`)
  createdProjectIds.push(result.value.id)
  return result.value
}

describe("createProject", () => {
  it("F-PS-010 · creates a project owned by the given session, defaulting status to draft", async () => {
    const ownerSessionId = freshSessionId()
    const result = await store.createProject({
      ownerSessionId,
      title: "골목 조우",
      sourcePrompt: "비 오는 골목에서 두 사람이 마주친다.",
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    createdProjectIds.push(result.value.id)

    expect(result.value.ownerSessionId).toBe(ownerSessionId)
    expect(result.value.title).toBe("골목 조우")
    expect(result.value.status).toBe("draft")
    expect(result.value.id).toBeTruthy()
    expect(result.value.createdAt).toBeTruthy()
    expect(result.value.updatedAt).toBeTruthy()
  })
})

describe("getProject", () => {
  it("F-PS-010 · returns the project when owned by the given session", async () => {
    const project = await createTestProject()

    const result = await store.getProject(project.id, project.ownerSessionId)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value).toEqual(project)
  })

  it("F-PS-010 · 타 사용자 프로젝트에 접근할 수 없다 — returns null for a different session", async () => {
    const project = await createTestProject()
    const otherSessionId = freshSessionId()

    const result = await store.getProject(project.id, otherSessionId)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value).toBeNull()
  })

  it("F-PS-010 · returns null for a nonexistent project id", async () => {
    const result = await store.getProject(
      "00000000-0000-0000-0000-000000000000",
      freshSessionId()
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value).toBeNull()
  })
})

describe("listProjects", () => {
  it("F-PS-010 · 최근 수정 순으로 목록이 표시된다 — most-recently-updated first", async () => {
    const ownerSessionId = freshSessionId()
    const first = await createTestProject({ ownerSessionId, title: "첫 번째" })
    const second = await createTestProject({ ownerSessionId, title: "두 번째" })

    // Touch `first` directly, well after `second` was created — this bumps
    // `first.updated_at` via the `projects_set_updated_at` trigger (see
    // supabase/migrations/20260806073119_create_projects.sql) to strictly
    // after `second`'s. `ProjectStore` has no rename/touch method (not part
    // of the D-06 interface this task implements), so this uses the raw
    // client only to *set up* the "recently modified" state under test —
    // the assertion below goes entirely through `store.listProjects`.
    const { error } = await rawClient
      .from("projects")
      .update({ title: "첫 번째 (수정됨)" })
      .eq("id", first.id)
    expect(error).toBeNull()

    const result = await store.listProjects(ownerSessionId)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.value.map((p) => p.id)).toEqual([first.id, second.id])
  })

  it("F-PS-010 · 타 사용자 프로젝트에 접근할 수 없다 — is scoped to one session, empty for a session with none", async () => {
    const ownerSessionId = freshSessionId()
    await createTestProject({ ownerSessionId })
    await createTestProject({ ownerSessionId })

    const otherSessionId = freshSessionId()
    const otherResult = await store.listProjects(otherSessionId)
    expect(otherResult.ok).toBe(true)
    if (!otherResult.ok) return
    expect(otherResult.value).toEqual([])

    const ownResult = await store.listProjects(ownerSessionId)
    expect(ownResult.ok).toBe(true)
    if (!ownResult.ok) return
    expect(ownResult.value).toHaveLength(2)
    expect(ownResult.value.every((p) => p.ownerSessionId === ownerSessionId)).toBe(
      true
    )
  })
})

describe("updateProjectStatus", () => {
  it("F-PS-010 · draft, ready, export failed 상태를 구분한다 — owner can move draft → ready → failed", async () => {
    const project = await createTestProject()
    expect(project.status).toBe("draft")

    const toReady = await store.updateProjectStatus(
      project.id,
      project.ownerSessionId,
      "ready"
    )
    expect(toReady.ok).toBe(true)
    if (!toReady.ok) return
    expect(toReady.value.status).toBe("ready")

    const toFailed = await store.updateProjectStatus(
      project.id,
      project.ownerSessionId,
      "failed"
    )
    expect(toFailed.ok).toBe(true)
    if (!toFailed.ok) return
    expect(toFailed.value.status).toBe("failed")
  })

  it("F-PS-010 · 타 사용자 프로젝트에 접근할 수 없다 — a non-owner gets not_found and the row is unchanged", async () => {
    const project = await createTestProject()
    const otherSessionId = freshSessionId()

    const result = await store.updateProjectStatus(
      project.id,
      otherSessionId,
      "ready"
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.kind).toBe("not_found")

    const stillOwned = await store.getProject(project.id, project.ownerSessionId)
    expect(stillOwned.ok).toBe(true)
    if (!stillOwned.ok) return
    expect(stillOwned.value?.status).toBe("draft")
  })

  it("F-PS-010 · rejects a status value outside draft/ready/failed", async () => {
    const project = await createTestProject()

    const result = await store.updateProjectStatus(
      project.id,
      project.ownerSessionId,
      "archived" as unknown as ProjectStatus
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.kind).not.toBe("not_found")

    const stillOwned = await store.getProject(project.id, project.ownerSessionId)
    expect(stillOwned.ok).toBe(true)
    if (!stillOwned.ok) return
    expect(stillOwned.value?.status).toBe("draft")
  })

  it("F-PS-010 · 최근 수정 순으로 목록이 표시된다 — updated_at advances so listProjects ordering changes", async () => {
    const ownerSessionId = freshSessionId()
    const first = await createTestProject({ ownerSessionId, title: "첫 번째" })
    const second = await createTestProject({ ownerSessionId, title: "두 번째" })

    const statusChange = await store.updateProjectStatus(
      first.id,
      ownerSessionId,
      "ready"
    )
    expect(statusChange.ok).toBe(true)
    if (!statusChange.ok) return
    expect(new Date(statusChange.value.updatedAt).getTime()).toBeGreaterThan(
      new Date(first.updatedAt).getTime()
    )

    const result = await store.listProjects(ownerSessionId)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.map((p) => p.id)).toEqual([first.id, second.id])
  })
})

describe("deleteProject", () => {
  it("F-PS-010 · 소유자만 프로젝트를 삭제할 수 있다 — owner deletes a project, cascading to its versions and shares", async () => {
    const ownerSessionId = freshSessionId()
    const project = await createTestProject({ ownerSessionId })

    const version = await store.appendVersion(
      project.id,
      ownerSessionId,
      buildGeneratedVersion({ projectId: project.id })
    )
    expect(version.ok).toBe(true)
    if (!version.ok) return

    const share = await store.createShare(project.id, ownerSessionId, version.value.id)
    expect(share.ok).toBe(true)
    if (!share.ok) return

    const result = await store.deleteProject(project.id, ownerSessionId)
    expect(result.ok).toBe(true)

    const { data: projectRows, error: projectError } = await rawClient
      .from("projects")
      .select("id")
      .eq("id", project.id)
    expect(projectError).toBeNull()
    expect(projectRows).toEqual([])

    const { data: versionRows, error: versionError } = await rawClient
      .from("scene_versions")
      .select("id")
      .eq("project_id", project.id)
    expect(versionError).toBeNull()
    expect(versionRows).toEqual([])

    const { data: shareRows, error: shareError } = await rawClient
      .from("shares")
      .select("token")
      .eq("project_id", project.id)
    expect(shareError).toBeNull()
    expect(shareRows).toEqual([])
  })

  it("F-PS-010 · 타 사용자 프로젝트에 접근할 수 없다 — a non-owner cannot delete, and the row survives", async () => {
    const project = await createTestProject()
    const otherSessionId = freshSessionId()

    const result = await store.deleteProject(project.id, otherSessionId)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.kind).toBe("not_found")

    const stillOwned = await store.getProject(project.id, project.ownerSessionId)
    expect(stillOwned.ok).toBe(true)
    if (!stillOwned.ok) return
    expect(stillOwned.value).not.toBeNull()
  })

  it("F-PS-010 · deleting a nonexistent project reports not_found rather than throwing", async () => {
    const result = await store.deleteProject(
      "00000000-0000-0000-0000-000000000000",
      freshSessionId()
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.kind).toBe("not_found")
  })
})
