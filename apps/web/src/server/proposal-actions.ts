"use server"

import { dbErrorMessage, toDbErrorCode } from "@leadstudio/db"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction } from "@/lib/auth"
import { proposalHtml, whatsappNumber, whatsappUrl } from "@/lib/billing/proposal"
import { isEmailConfigured, sendEmail } from "@/lib/email"
import { serverEnv } from "@/lib/env"
import { appOrigin } from "@/lib/request-origin"
import { logger } from "@/lib/logger"
import { getMyProfile } from "@/lib/profile"
import { checkRateLimit } from "@/lib/rate-limit"
import { encryptShareToken, shareKey } from "@/lib/share-token"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

const FORBIDDEN = failure("Você não tem permissão para esta ação.", { code: "forbidden" })

const templateSchema = z.object({
  orgId: uuidSchema,
  templateId: uuidSchema.nullable(),
  name: z.string().trim().min(2, "Dê um nome ao modelo.").max(80),
  subject: z.string().trim().min(2, "Escreva o assunto.").max(200),
  emailBody: z.string().trim().min(10, "Escreva o texto do e-mail.").max(8000),
  whatsappBody: z.string().trim().min(10, "Escreva a mensagem do WhatsApp.").max(3000),
  isDefault: z.boolean(),
})

export async function saveProposalTemplateAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = parseInput(templateSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "proposals.templates")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED
  const d = parsed.data
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("save_proposal_template", {
    p_org: ctx.org.id,
    p_template: d.templateId,
    p_name: d.name,
    p_subject: d.subject,
    p_email_body: d.emailBody,
    p_whatsapp_body: d.whatsappBody,
    p_default: d.isDefault,
  })
  if (error || !data) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })
  revalidatePath(`/o/${ctx.org.slug}/settings/proposals`)
  return success({ id: data }, "Modelo salvo.")
}

export async function deleteProposalTemplateAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(z.object({ orgId: uuidSchema, templateId: uuidSchema }), input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "proposals.templates")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED
  const supabase = await createClient()
  const { error } = await supabase.rpc("delete_proposal_template", { p_template: parsed.data.templateId })
  if (error) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })
  revalidatePath(`/o/${ctx.org.slug}/settings/proposals`)
  return success(undefined, "Modelo excluído.")
}

const sendSchema = z.object({
  orgId: uuidSchema,
  leadId: uuidSchema,
  prototypeId: uuidSchema,
  templateId: uuidSchema.nullable(),
  planId: uuidSchema.nullable(),
  channel: z.enum(["email", "whatsapp"]),
  recipient: z.string().trim().min(3).max(320),
  subject: z.string().trim().max(200).default(""),
  /** Texto final escrito pelo vendedor; {{link}} é trocado aqui pelo link novo da prévia. */
  body: z.string().trim().min(10, "Escreva a mensagem.").max(10_000),
})

/**
 * Envia a proposta: cria um link novo da prévia (30 dias), troca {{link}} no
 * texto e manda por e-mail (Resend) ou devolve o link do WhatsApp com a
 * mensagem pronta (o vendedor envia pelo próprio WhatsApp).
 */
export async function sendProposalAction(input: unknown): Promise<ActionResult<{ whatsappUrl: string | null; previewUrl: string }>> {
  const parsed = parseInput(sendSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "proposals.send")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("proposal", ctx.user.id))) return RATE_LIMITED
  const d = parsed.data

  // Destinatário validado antes de criar o link.
  let recipient = d.recipient
  if (d.channel === "email") {
    const email = z.email().safeParse(recipient)
    if (!email.success) return failure("E-mail do destinatário inválido.", { fieldErrors: { recipient: "E-mail inválido." } })
    if (!d.subject) return failure("Escreva o assunto.", { fieldErrors: { subject: "Escreva o assunto." } })
    if (!isEmailConfigured()) return failure("O envio de e-mail não está configurado no servidor (EMAIL_PROVIDER).", { code: "not_configured" })
  } else {
    const phone = whatsappNumber(recipient)
    if (!phone) return failure("Número de WhatsApp inválido. Use DDD + número.", { fieldErrors: { recipient: "Número inválido." } })
    recipient = phone
  }

  const supabase = await createClient()
  const { data: links, error: linkError } = await supabase.rpc("create_prototype_share_link", { p_prototype: d.prototypeId, p_days: 30 })
  const link = links?.[0]
  if (linkError || !link) return failure(dbErrorMessage(linkError), { code: toDbErrorCode(linkError) })
  const key = shareKey(serverEnv().SHARE_LINK_KEY)
  if (key) {
    const { error } = await supabase.rpc("set_share_link_ciphertext", { p_link: link.link_id, p_ciphertext: encryptShareToken(link.token, link.link_id, key) })
    if (error) logger.warn({ err: error }, "proposta: link criado sem cópia cifrada")
  }
  const origin = await appOrigin()
  const previewUrl = `${origin}/p/${link.token}`
  const body = d.body.replace(/\{\{\s*link\s*\}\}/gi, previewUrl)
  // Sem {{link}} no texto, o link vai ao final (a proposta sempre leva a prévia).
  const finalBody = body.includes(previewUrl) ? body : `${body}\n\n${previewUrl}`

  if (d.channel === "email") {
    const profile = await getMyProfile()
    const result = await sendEmail({ to: recipient, subject: d.subject, text: finalBody, html: proposalHtml(finalBody), replyTo: profile?.email ?? ctx.user.email ?? undefined })
    if (!result.delivered) {
      await supabase.rpc("revoke_prototype_share_link", { p_link: link.link_id })
      return failure("O e-mail não foi enviado pelo provedor. Tente novamente.")
    }
  }

  const { error } = await supabase.rpc("record_proposal", {
    p_lead: d.leadId,
    p_prototype: d.prototypeId,
    p_template: d.templateId,
    p_plan: d.planId,
    p_share_link: link.link_id,
    p_channel: d.channel,
    p_recipient: recipient,
    p_subject: d.channel === "email" ? d.subject : null,
    p_body: finalBody,
  })
  if (error) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })

  revalidatePath(`/o/${ctx.org.slug}/prototypes/${d.prototypeId}`)
  revalidatePath(`/o/${ctx.org.slug}/leads/${d.leadId}`)
  return success(
    { whatsappUrl: d.channel === "whatsapp" ? whatsappUrl(recipient, finalBody) : null, previewUrl },
    d.channel === "email" ? "Proposta enviada por e-mail." : "Mensagem pronta. Abra o WhatsApp para enviar.",
  )
}
