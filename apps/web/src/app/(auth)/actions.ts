"use server"

import { safeRedirectPath } from "@leadstudio/security"
import { redirect } from "next/navigation"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { logAccountEvent } from "@/lib/audit"
import { authErrorMessage } from "@/lib/auth-errors"
import { publicEnv } from "@/lib/env"
import { logger } from "@/lib/logger"
import { checkRateLimit } from "@/lib/rate-limit"
import { createClient } from "@/lib/supabase/server"
import { emailOnlySchema, newPasswordSchema, signInSchema, signUpSchema } from "@/lib/validation"

export async function signInAction(input: unknown): Promise<ActionResult<never>> {
  const parsed = parseInput(signInSchema, input)
  if (!parsed.ok) return parsed.result
  const { email, password, next } = parsed.data
  if (!(await checkRateLimit("signIn", email))) return RATE_LIMITED

  const supabase = await createClient()
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) {
    if (error.code !== "invalid_credentials") logger.warn({ code: error.code }, "falha de login")
    return failure(authErrorMessage(error), { code: error.code })
  }
  await logAccountEvent(supabase, "auth.signed_in", { method: "password" })

  const target = safeRedirectPath(next, "/onboarding")
  const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel()
  if (aal?.nextLevel === "aal2" && aal.currentLevel !== "aal2") {
    redirect(`/mfa?next=${encodeURIComponent(target)}`)
  }
  redirect(target)
}

export async function signUpAction(input: unknown): Promise<ActionResult<never>> {
  const parsed = parseInput(signUpSchema, input)
  if (!parsed.ok) return parsed.result
  const { email, password, fullName } = parsed.data
  if (!(await checkRateLimit("signUp", email))) return RATE_LIMITED

  const supabase = await createClient()
  const { error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      data: { full_name: fullName },
      emailRedirectTo: `${publicEnv().NEXT_PUBLIC_APP_URL}/auth/callback?next=/onboarding`,
    },
  })
  if (error) return failure(authErrorMessage(error), { code: error.code })
  // Resposta idêntica para e-mails já cadastrados (sem enumeração de contas).
  redirect(`/verify-email?email=${encodeURIComponent(email)}`)
}

export async function resendConfirmationAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(emailOnlySchema, input)
  if (!parsed.ok) return parsed.result
  if (!(await checkRateLimit("signUp", parsed.data.email))) return RATE_LIMITED
  const supabase = await createClient()
  const { error } = await supabase.auth.resend({
    type: "signup",
    email: parsed.data.email,
    options: { emailRedirectTo: `${publicEnv().NEXT_PUBLIC_APP_URL}/auth/callback?next=/onboarding` },
  })
  if (error && error.status === 429) return failure(authErrorMessage(error))
  return success(null, "Se houver um cadastro pendente para este e-mail, enviamos um novo link.")
}

export async function requestPasswordResetAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(emailOnlySchema, input)
  if (!parsed.ok) return parsed.result
  if (!(await checkRateLimit("passwordReset", parsed.data.email))) return RATE_LIMITED
  const supabase = await createClient()
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: `${publicEnv().NEXT_PUBLIC_APP_URL}/auth/callback?next=/reset-password`,
  })
  if (error && error.status !== 429) logger.warn({ code: error.code }, "falha ao solicitar redefinição")
  // Mesma resposta exista ou não a conta.
  return success(null, "Se o e-mail estiver cadastrado, você receberá um link para redefinir a senha.")
}

export async function resetPasswordAction(input: unknown): Promise<ActionResult<never>> {
  const parsed = parseInput(newPasswordSchema, input)
  if (!parsed.ok) return parsed.result
  const supabase = await createClient()
  const { error } = await supabase.auth.updateUser({ password: parsed.data.password })
  if (error) {
    if (error.code === "insufficient_aal") redirect("/mfa?next=/reset-password")
    return failure(authErrorMessage(error), { code: error.code })
  }
  await logAccountEvent(supabase, "auth.password_reset")
  // Encerra as demais sessões após a redefinição.
  await supabase.auth.signOut({ scope: "others" })
  redirect("/onboarding?password=updated")
}
