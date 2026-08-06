import { afterEach, beforeAll, describe, expect, it } from "vitest"

import { freshSessionId } from "./support/fixtures.js"
import {
  deleteProjects,
  ensureStackReachable,
  rawClient,
  store,
} from "./support/store.js"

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
