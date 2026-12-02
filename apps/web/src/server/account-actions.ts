"use server"

import { dbErrorMessage } from "@leadstudio/db"
import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { logAccountEvent } from "@/lib/audit"
import { authErrorMessage } from "@/lib/auth-errors"
import { getCurrentUser } from "@/lib/auth"
import { checkRateLimit } from "@/lib/rate-limit"
import { createClient } from "@/lib/supabase/server"
import { changePasswordSchema, profileSchema, totpCodeSchema, uuidSchema } from "@/lib/validation"

async function requireActionUser() {
  const user = await getCurrentUser()
  if (!user) redirect("/login")
  return user
}

export async function updateProfileAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(profileSchema, input)
  if (!parsed.ok) return parsed.result
  const user = await requireActionUser()
  const supabase = await createClient()
  const { error } = await supabase
    .from("profiles")
    .update({ full_name: parsed.data.fullName })
    .eq("id", user.id)
  if (error) return failure(dbErrorMessage(error))
  await logAccountEvent(supabase, "profile.updated")
  revalidatePath("/", "layout")
  return success(null, "Perfil atualizado.")
}

export interface PasswordChangeResult {
  needsNonce: boolean
}

/**
 * Altera a senha. Com "secure password change" ativo, o Supabase pode exigir
 * reautenticação: enviamos um código por e-mail e solicitamos o nonce.
 */
export async function changePasswordAction(input: unknown): Promise<ActionResult<PasswordChangeResult>> {
  const parsed = parseInput(changePasswordSchema, input)
  if (!parsed.ok) return parsed.result
  const user = await requireActionUser()
  if (!(await checkRateLimit("passwordReset", user.id))) return RATE_LIMITED
  const supabase = await createClient()
  const { error } = await supabase.auth.updateUser({
    password: parsed.data.password,
    ...(parsed.data.nonce ? { nonce: parsed.data.nonce } : {}),
  })
  if (error?.code === "reauthentication_needed") {
    const { error: reauthError } = await supabase.auth.reauthenticate()
    if (reauthError) return failure(authErrorMessage(reauthError))
    return success({ needsNonce: true }, "Enviamos um código de confirmação para o seu e-mail.")
  }
  if (error) return failure(authErrorMessage(error), { code: error.code })
  await logAccountEvent(supabase, "auth.password_changed")
  await supabase.auth.signOut({ scope: "others" })
  return success({ needsNonce: false }, "Senha alterada. As demais sessões foram encerradas.")
}

export interface MfaEnrollment {
  factorId: string
  qrCode: string
  secret: string
}

export async function startMfaEnrollmentAction(input: unknown): Promise<ActionResult<MfaEnrollment>> {
  const parsed = parseInput(z.object({ friendlyName: z.string().trim().min(1).max(40) }), input)
  if (!parsed.ok) return parsed.result
  await requireActionUser()
  const supabase = await createClient()
  // Remove inscrições anteriores não verificadas para evitar acúmulo.
  const { data: factors } = await supabase.auth.mfa.listFactors()
  for (const factor of factors?.all ?? []) {
    if (factor.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: factor.id })
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: "totp",
    friendlyName: `${parsed.data.friendlyName} · ${Date.now().toString(36)}`,
    issuer: "LeadStudio AI",
  })
  if (error || !data) return failure(authErrorMessage(error))
  return success({ factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret })
}

export async function confirmMfaEnrollmentAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(z.object({ factorId: uuidSchema, code: totpCodeSchema }), input)
  if (!parsed.ok) return parsed.result
  const user = await requireActionUser()
  if (!(await checkRateLimit("mfaVerify", user.id))) return RATE_LIMITED
  const supabase = await createClient()
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: parsed.data.factorId, code: parsed.data.code })
  if (error) return failure(authErrorMessage(error), { fieldErrors: { code: authErrorMessage(error) } })
  await logAccountEvent(supabase, "auth.mfa_enrolled")
  revalidatePath("/account/security")
  return success(null, "Verificação em duas etapas ativada.")
}

export async function removeMfaFactorAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(z.object({ factorId: uuidSchema }), input)
  if (!parsed.ok) return parsed.result
  await requireActionUser()
  const supabase = await createClient()
  const { error } = await supabase.auth.mfa.unenroll({ factorId: parsed.data.factorId })
  if (error) return failure(authErrorMessage(error), { code: error.code })
  await logAccountEvent(supabase, "auth.mfa_unenrolled")
  // Atualiza o JWT para refletir o novo nível de garantia.
  await supabase.auth.refreshSession()
  revalidatePath("/account/security")
  return success(null, "Autenticador removido.")
}

export async function revokeSessionAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(z.object({ sessionId: uuidSchema }), input)
  if (!parsed.ok) return parsed.result
  await requireActionUser()
  const supabase = await createClient()
  const { error } = await supabase.rpc("revoke_my_session", { p_session: parsed.data.sessionId })
  if (error) return failure(dbErrorMessage(error))
  revalidatePath("/account/security")
  return success(null, "Sessão encerrada.")
}

export async function signOutOtherSessionsAction(): Promise<ActionResult<null>> {
  await requireActionUser()
  const supabase = await createClient()
  const { error } = await supabase.auth.signOut({ scope: "others" })
  if (error) return failure(authErrorMessage(error))
  await logAccountEvent(supabase, "auth.sessions_revoked")
  revalidatePath("/account/security")
  return success(null, "As demais sessões foram encerradas.")
}
