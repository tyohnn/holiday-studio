import { afterEach, beforeAll, describe, expect, it } from "vitest"

import { buildGeneratedVersion, freshSessionId } from "./support/fixtures.js"
import { deleteProjects, ensureStackReachable, store } from "./support/store.js"

beforeAll(ensureStackReachable)

const createdProjectIds: string[] = []

afterEach(async () => {
  await deleteProjects(createdProjectIds)
  createdProjectIds.length = 0
})

async function setUpProjectWithVersion(ownerSessionId: string) {
  const projectResult = await store.createProject({
    ownerSessionId,
    title: "공유 테스트 프로젝트",
    sourcePrompt: "이건 절대 공유 뷰어에 노출되면 안 되는 원문 프롬프트다.",
  })
  if (!projectResult.ok) {
    throw new Error(`fixture setup failed: ${projectResult.error.message}`)
  }
  createdProjectIds.push(projectResult.value.id)

  const versionResult = await store.appendVersion(
    projectResult.value.id,
    ownerSessionId,
    buildGeneratedVersion({ projectId: projectResult.value.id })
  )
  if (!versionResult.ok) {
    throw new Error(`fixture setup failed: ${versionResult.error.message}`)
  }

  return { project: projectResult.value, version: versionResult.value }
}

describe("createShare", () => {
  it("F-PS-009 · a project owner can create a share for one of their versions", async () => {
    const ownerSessionId = freshSessionId()
    const { project, version } = await setUpProjectWithVersion(ownerSessionId)

    const result = await store.createShare(
      project.id,
      ownerSessionId,
      version.id
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value.projectId).toBe(project.id)
    expect(result.value.versionId).toBe(version.id)
    expect(result.value.revokedAt).toBeNull()
    // "추측하기 어려운 token" — sanity-check it isn't a small sequential id.
    expect(result.value.token.length).toBeGreaterThanOrEqual(24)
  })

  it("F-PS-009 · a non-owner cannot create a share for someone else's project", async () => {
    const ownerSessionId = freshSessionId()
    const { project, version } = await setUpProjectWithVersion(ownerSessionId)

    const result = await store.createShare(
      project.id,
      freshSessionId(),
      version.id
    )

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.kind).toBe("not_found")
    if (result.error.kind !== "not_found") return
    expect(result.error.entity).toBe("project")
  })

  it("F-PS-009 · rejects a versionId that doesn't belong to the given project", async () => {
    const ownerSessionId = freshSessionId()
    const { project } = await setUpProjectWithVersion(ownerSessionId)

    const result = await store.createShare(
      project.id,
      ownerSessionId,
      "00000000-0000-0000-0000-000000000000"
    )

    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.kind).toBe("not_found")
    if (result.error.kind !== "not_found") return
    expect(result.error.entity).toBe("scene_version")
  })
})

describe("resolveShare", () => {
  it("F-PS-009 · 방문자가 로그인 없이 재생한다 — resolves the pinned version + a public project projection while live", async () => {
    const ownerSessionId = freshSessionId()
    const { project, version } = await setUpProjectWithVersion(ownerSessionId)
    const share = await store.createShare(project.id, ownerSessionId, version.id)
    expect(share.ok).toBe(true)
    if (!share.ok) return

    const resolved = await store.resolveShare(share.value.token)

    expect(resolved.ok).toBe(true)
    if (!resolved.ok) return
    expect(resolved.value).not.toBeNull()
    expect(resolved.value?.version.id).toBe(version.id)
    expect(resolved.value?.version.graph).toEqual(version.graph)
    expect(resolved.value?.project.id).toBe(project.id)
    expect(resolved.value?.project.title).toBe(project.title)
  })

  it("F-PS-009 · 방문자는 편집·원본 graph 접근이 불가능하다 — the public projection never carries ownerSessionId or sourcePrompt", async () => {
    const ownerSessionId = freshSessionId()
    const { project, version } = await setUpProjectWithVersion(ownerSessionId)
    const share = await store.createShare(project.id, ownerSessionId, version.id)
    expect(share.ok).toBe(true)
    if (!share.ok) return

    const resolved = await store.resolveShare(share.value.token)
    expect(resolved.ok).toBe(true)
    if (!resolved.ok || !resolved.value) return

    const publicProject: Record<string, unknown> = resolved.value.project
    expect(publicProject.ownerSessionId).toBeUndefined()
    expect(publicProject.sourcePrompt).toBeUndefined()
    expect(publicProject.status).toBeUndefined()
    expect(Object.keys(publicProject).sort()).toEqual(["id", "title"])
  })

  it("F-PS-009 · 잘못된 token — resolves to null (not an error) for an unknown token", async () => {
    const result = await store.resolveShare("this-token-was-never-issued")
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.value).toBeNull()
  })

  it("F-PS-009 · 비활성화 직후 링크 접근이 차단된다 — resolves to null immediately after revoke", async () => {
    const ownerSessionId = freshSessionId()
    const { project, version } = await setUpProjectWithVersion(ownerSessionId)
    const share = await store.createShare(project.id, ownerSessionId, version.id)
    expect(share.ok).toBe(true)
    if (!share.ok) return

    const beforeRevoke = await store.resolveShare(share.value.token)
    expect(beforeRevoke.ok).toBe(true)
    if (beforeRevoke.ok) expect(beforeRevoke.value).not.toBeNull()

    const revoked = await store.revokeShare(share.value.token, ownerSessionId)
    expect(revoked.ok).toBe(true)

    const afterRevoke = await store.resolveShare(share.value.token)
    expect(afterRevoke.ok).toBe(true)
    if (!afterRevoke.ok) return
    expect(afterRevoke.value).toBeNull()
  })
})

describe("revokeShare", () => {
  it("F-PS-009 · 소유자: ... 비활성화 — the owner can revoke their own share", async () => {
    const ownerSessionId = freshSessionId()
    const { project, version } = await setUpProjectWithVersion(ownerSessionId)
    const share = await store.createShare(project.id, ownerSessionId, version.id)
    expect(share.ok).toBe(true)
    if (!share.ok) return

    const result = await store.revokeShare(share.value.token, ownerSessionId)
    expect(result.ok).toBe(true)
  })

  it("F-PS-009 · revoking is idempotent — revoking an already-revoked token is still a success", async () => {
    const ownerSessionId = freshSessionId()
    const { project, version } = await setUpProjectWithVersion(ownerSessionId)
    const share = await store.createShare(project.id, ownerSessionId, version.id)
    expect(share.ok).toBe(true)
    if (!share.ok) return

    const first = await store.revokeShare(share.value.token, ownerSessionId)
    expect(first.ok).toBe(true)
    const second = await store.revokeShare(share.value.token, ownerSessionId)
    expect(second.ok).toBe(true)
  })

  it("F-PS-009 · a non-owner cannot revoke someone else's share, and the share stays live", async () => {
    const ownerSessionId = freshSessionId()
    const { project, version } = await setUpProjectWithVersion(ownerSessionId)
    const share = await store.createShare(project.id, ownerSessionId, version.id)
    expect(share.ok).toBe(true)
    if (!share.ok) return

    const result = await store.revokeShare(share.value.token, freshSessionId())
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.kind).toBe("not_found")

    const stillLive = await store.resolveShare(share.value.token)
    expect(stillLive.ok).toBe(true)
    if (stillLive.ok) expect(stillLive.value).not.toBeNull()
  })

  it("F-PS-009 · revoking an unknown token fails cleanly instead of throwing", async () => {
    const result = await store.revokeShare(
      "this-token-was-never-issued",
      freshSessionId()
    )
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error.kind).toBe("not_found")
  })
})
