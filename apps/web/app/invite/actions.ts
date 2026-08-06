"use server"

import { cookies } from "next/headers"
import { redirect } from "next/navigation"

import {
  INVITE_COOKIE_MAX_AGE_SECONDS,
  INVITE_COOKIE_NAME,
  INVITE_COOKIE_VALUE,
  verifyInviteCode,
} from "@/lib/invite"
import type { InviteActionState } from "@/lib/invite-state"

export async function submitInviteCode(
  _prevState: InviteActionState,
  formData: FormData
): Promise<InviteActionState> {
  const raw = formData.get("code")
  const code = typeof raw === "string" ? raw.trim() : ""

  if (!code) {
    return { status: "error", message: "초대 코드를 입력해 주세요." }
  }

  if (!verifyInviteCode(code)) {
    return { status: "error", message: "초대 코드가 올바르지 않아요. 다시 확인해 주세요." }
  }

  const store = await cookies()
  store.set(INVITE_COOKIE_NAME, INVITE_COOKIE_VALUE, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: INVITE_COOKIE_MAX_AGE_SECONDS,
  })

  redirect("/")
}
