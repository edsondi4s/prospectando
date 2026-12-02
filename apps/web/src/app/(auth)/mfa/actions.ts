"use server"

import { safeRedirectPath } from "@leadstudio/security"
import { redirect } from "next/navigation"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, type ActionResult } from "@/lib/action"
import { logAccountEvent } from "@/lib/audit"
import { authErrorMessage } from "@/lib/auth-errors"
import { checkRateLimit } from "@/lib/rate-limit"
import { createClient } from "@/lib/supabase/server"
import { totpCodeSchema, uuidSchema } from "@/lib/validation"

const verifySchema = z.object({ factorId: uuidSchema, code: totpCodeSchema, next: z.string().max(2048).optional() })

export async function verifyMfaAction(input: unknown): Promise<ActionResult<never>> {
  const parsed = parseInput(verifySchema, input)
  if (!parsed.ok) return parsed.result
  const supabase = await createClient()
  const { data: userData } = await supabase.auth.getUser()
  if (!userData.user) redirect("/login")
  if (!(await checkRateLimit("mfaVerify", userData.user.id))) return RATE_LIMITED

  const { error } = await supabase.auth.mfa.challengeAndVerify({
    factorId: parsed.data.factorId,
    code: parsed.data.code,
  })
  if (error) return failure(authErrorMessage(error), { fieldErrors: { code: authErrorMessage(error) } })
  await logAccountEvent(supabase, "auth.mfa_verified")
  redirect(safeRedirectPath(parsed.data.next, "/onboarding"))
}
