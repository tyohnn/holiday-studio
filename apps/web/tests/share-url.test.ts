import { describe, expect, it } from "vitest"

import { buildShareUrl } from "@/lib/studio/share-url"

describe("F-PS-009 · share URL 생성", () => {
  it("F-PS-009 · /s/[token] 라우트로 unlisted 링크를 만든다", () => {
    expect(buildShareUrl("https://previz.example", "abc123")).toBe(
      "https://previz.example/s/abc123"
    )
  })

  it("F-PS-009 · origin 끝의 슬래시를 제거한다", () => {
    expect(buildShareUrl("https://previz.example/", "abc123")).toBe(
      "https://previz.example/s/abc123"
    )
    expect(buildShareUrl("https://previz.example///", "abc123")).toBe(
      "https://previz.example/s/abc123"
    )
  })

  it("F-PS-009 · token을 URL-safe하게 인코딩한다", () => {
    expect(buildShareUrl("https://previz.example", "a b/c")).toBe(
      "https://previz.example/s/a%20b%2Fc"
    )
  })

  it("F-PS-009 · 로컬 개발 origin에서도 동작한다", () => {
    expect(buildShareUrl("http://localhost:3000", "tok_xyz")).toBe(
      "http://localhost:3000/s/tok_xyz"
    )
  })
})
