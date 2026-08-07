/**
 * Shared type/constant for the invite form's `useActionState` — split out
 * for the same reason `compose-state.ts` is: a `"use server"` file may
 * only export async functions.
 */
export type InviteActionState = {
  status: "idle" | "error"
  message?: string
}

export const inviteInitialState: InviteActionState = { status: "idle" }
