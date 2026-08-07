/**
 * Shared type/constant for the Compose form's `useActionState`.
 *
 * Kept out of `app/actions.ts` on purpose: a `"use server"` file may only
 * export async functions, so the initial-state constant (and the type,
 * though types are erased at build time) live here instead.
 */
export type ComposeActionState = {
  status: "idle" | "error"
  message?: string
  example?: string
}

export const composeInitialState: ComposeActionState = { status: "idle" }
