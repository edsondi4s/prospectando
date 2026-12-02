"use server"

import { dbErrorMessage, toDbErrorCode } from "@leadstudio/db"
import { ROLE_LABELS } from "@leadstudio/security"
import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction, getCurrentUser } from "@/lib/auth"
import { invitationEmail, sendEmail } from "@/lib/email"
import { publicEnv } from "@/lib/env"
import { checkRateLimit } from "@/lib/rate-limit"
import { createClient } from "@/lib/supabase/server"
import { createOrgSchema, emailSchema, orgNameSchema, roleSchema, slugSchema, uuidSchema } from "@/lib/validation"

const FORBIDDEN = failure("Você não tem permissão para esta ação.", { code: "forbidden" })

export async function createOrganizationAction(input: unknown): Promise<ActionResult<never>> {
  const parsed = parseInput(createOrgSchema, input)
  if (!parsed.ok) return parsed.result
  const user = await getCurrentUser()
  if (!user) redirect("/login")
  if (!(await checkRateLimit("mutation", user.id))) return RATE_LIMITED

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("create_organization", { p_name: parsed.data.name, p_slug: parsed.data.slug })
  if (error || !data) {
    const code = toDbErrorCode(error)
    return failure(dbErrorMessage(error), code === "slug_taken" ? { fieldErrors: { slug: dbErrorMessage(error) } } : {})
  }
  redirect(`/o/${data.slug}`)
}

const updateOrgSchema = z.object({ orgId: uuidSchema, name: orgNameSchema, requireMfa: z.boolean() })

export async function updateOrganizationAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(updateOrgSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "org.manage")
  if (!ctx) return FORBIDDEN
  const supabase = await createClient()
  const { error } = await supabase.rpc("update_organization", {
    p_org: parsed.data.orgId,
    p_name: parsed.data.name,
    p_require_mfa: parsed.data.requireMfa,
  })
  if (error) return failure(dbErrorMessage(error))
  revalidatePath(`/o/${ctx.org.slug}`, "layout")
  return success(null, "Organização atualizada.")
}

const deleteOrgSchema = z.object({ orgId: uuidSchema, confirmSlug: slugSchema })

export async function deleteOrganizationAction(input: unknown): Promise<ActionResult<never>> {
  const parsed = parseInput(deleteOrgSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "org.manage")
  if (!ctx) return FORBIDDEN
  const supabase = await createClient()
  const { error } = await supabase.rpc("delete_organization", {
    p_org: parsed.data.orgId,
    p_confirm_slug: parsed.data.confirmSlug,
  })
  if (error) return failure(dbErrorMessage(error), { fieldErrors: { confirmSlug: dbErrorMessage(error) } })
  redirect("/onboarding")
}

const inviteSchema = z.object({ orgId: uuidSchema, email: emailSchema, role: roleSchema })

export interface InvitationCreated {
  link: string
  email: string
  delivered: boolean
  deliveryIssue?: "not_configured" | "provider_error" | undefined
}

export async function inviteMemberAction(input: unknown): Promise<ActionResult<InvitationCreated>> {
  const parsed = parseInput(inviteSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "members.manage")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("invite", ctx.user.id))) return RATE_LIMITED

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("create_invitation", {
    p_org: parsed.data.orgId,
    p_email: parsed.data.email,
    p_role: parsed.data.role,
  })
  const created = data?.[0]
  if (error || !created) return failure(dbErrorMessage(error))

  const link = `${publicEnv().NEXT_PUBLIC_APP_URL}/invite/${created.token}`
  const { data: profile } = await supabase.from("profiles").select("full_name, email").eq("id", ctx.user.id).single()
  const mail = invitationEmail({
    orgName: ctx.org.name,
    roleLabel: ROLE_LABELS[parsed.data.role],
    link,
    inviter: profile?.full_name || profile?.email || "Um administrador",
  })
  const delivery = await sendEmail({ to: parsed.data.email, ...mail })
  revalidatePath(`/o/${ctx.org.slug}/settings/members`)
  return success({
    link,
    email: parsed.data.email,
    delivered: delivery.delivered,
    deliveryIssue: delivery.delivered ? undefined : delivery.reason,
  })
}

const revokeSchema = z.object({ orgId: uuidSchema, invitationId: uuidSchema })

export async function revokeInvitationAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(revokeSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "members.manage")
  if (!ctx) return FORBIDDEN
  const supabase = await createClient()
  const { error } = await supabase.rpc("revoke_invitation", { p_invitation: parsed.data.invitationId })
  if (error) return failure(dbErrorMessage(error))
  revalidatePath(`/o/${ctx.org.slug}/settings/members`)
  return success(null, "Convite revogado.")
}

const roleChangeSchema = z.object({ orgId: uuidSchema, userId: uuidSchema, role: roleSchema })

export async function changeMemberRoleAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(roleChangeSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "members.manage")
  if (!ctx) return FORBIDDEN
  const supabase = await createClient()
  const { error } = await supabase.rpc("update_member_role", {
    p_org: parsed.data.orgId,
    p_user: parsed.data.userId,
    p_role: parsed.data.role,
  })
  if (error) return failure(dbErrorMessage(error))
  revalidatePath(`/o/${ctx.org.slug}`, "layout")
  return success(null, "Papel atualizado.")
}

const removeSchema = z.object({ orgId: uuidSchema, userId: uuidSchema })

/** Remove membro (admin) ou sai da organização (próprio usuário). */
export async function removeMemberAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(removeSchema, input)
  if (!parsed.ok) return parsed.result
  const user = await getCurrentUser()
  if (!user) redirect("/login")
  const leaving = user.id === parsed.data.userId
  const ctx = leaving ? { org: null } : await authorizeOrgAction(parsed.data.orgId, "members.manage")
  if (!ctx) return FORBIDDEN
  const supabase = await createClient()
  const { error } = await supabase.rpc("remove_member", { p_org: parsed.data.orgId, p_user: parsed.data.userId })
  if (error) return failure(dbErrorMessage(error))
  if (leaving) redirect("/onboarding")
  if (ctx.org) revalidatePath(`/o/${ctx.org.slug}/settings/members`)
  return success(null, "Membro removido.")
}

export async function acceptInvitationAction(input: unknown): Promise<ActionResult<never>> {
  const parsed = parseInput(z.object({ token: z.string().regex(/^[0-9a-f]{64}$/) }), input)
  if (!parsed.ok) return failure("Convite inválido.")
  const user = await getCurrentUser()
  if (!user) redirect("/login")
  if (!(await checkRateLimit("mutation", user.id))) return RATE_LIMITED
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("accept_invitation", { p_token: parsed.data.token })
  const accepted = data?.[0]
  if (error || !accepted) return failure(dbErrorMessage(error))
  redirect(`/o/${accepted.slug}`)
}
