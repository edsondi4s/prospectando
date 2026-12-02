import { z } from "zod"

/** Resultado padronizado de Server Actions (serializável). */
export type ActionResult<T = undefined> =
  | { ok: true; data: T; message?: string | undefined }
  | { ok: false; error: string; fieldErrors?: Record<string, string> | undefined; code?: string | undefined }

export function success<T>(data: T, message?: string): ActionResult<T> {
  return { ok: true, data, message }
}

export function failure(error: string, extra?: { fieldErrors?: Record<string, string>; code?: string }): ActionResult<never> {
  return { ok: false, error, ...extra }
}

/** Valida a entrada de uma Server Action — nunca confiar no cliente. */
export function parseInput<S extends z.ZodType>(
  schema: S,
  input: unknown,
): { ok: true; data: z.infer<S> } | { ok: false; result: ActionResult<never> } {
  const parsed = schema.safeParse(input)
  if (parsed.success) return { ok: true, data: parsed.data }
  const fieldErrors: Record<string, string> = {}
  for (const issue of parsed.error.issues) {
    const key = issue.path.join(".") || "_"
    fieldErrors[key] ??= issue.message
  }
  return { ok: false, result: failure("Revise os campos destacados.", { fieldErrors }) }
}

export const RATE_LIMITED = failure("Muitas tentativas. Aguarde alguns minutos e tente novamente.", {
  code: "rate_limited",
})
