import "server-only"

import { serverEnv } from "./env"
import { logger } from "./logger"

export interface EmailMessage {
  to: string
  subject: string
  html: string
  text: string
  /** Respostas do destinatário vão para este endereço (ex.: o vendedor). */
  replyTo?: string | undefined
}

export type EmailResult = { delivered: true } | { delivered: false; reason: "not_configured" | "provider_error" }

export function isEmailConfigured(): boolean {
  return serverEnv().EMAIL_PROVIDER !== undefined
}

/** Envia e-mail transacional pelo provedor configurado (sem fallback simulado). */
export async function sendEmail(message: EmailMessage): Promise<EmailResult> {
  const env = serverEnv()
  if (env.EMAIL_PROVIDER !== "resend" || !env.RESEND_API_KEY || !env.EMAIL_FROM) {
    return { delivered: false, reason: "not_configured" }
  }
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: [message.to],
        subject: message.subject,
        html: message.html,
        text: message.text,
        ...(message.replyTo ? { reply_to: message.replyTo } : {}),
      }),
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) {
      logger.error({ status: response.status }, "falha no envio de e-mail")
      return { delivered: false, reason: "provider_error" }
    }
    return { delivered: true }
  } catch (error) {
    logger.error({ err: error }, "erro ao contatar provedor de e-mail")
    return { delivered: false, reason: "provider_error" }
  }
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
}

export function invitationEmail(input: { orgName: string; roleLabel: string; link: string; inviter: string }): Omit<EmailMessage, "to"> {
  const org = escapeHtml(input.orgName)
  const inviter = escapeHtml(input.inviter)
  const role = escapeHtml(input.roleLabel)
  const link = escapeHtml(input.link)
  return {
    subject: `Convite para ${input.orgName} no LeadStudio AI`,
    text: `${input.inviter} convidou você para participar de ${input.orgName} como ${input.roleLabel}.\n\nAceite o convite: ${input.link}\n\nO link expira em 7 dias.`,
    html: `<p>${inviter} convidou você para participar de <strong>${org}</strong> como <strong>${role}</strong>.</p><p><a href="${link}">Aceitar convite</a></p><p>O link expira em 7 dias. Se você não esperava este convite, ignore esta mensagem.</p>`,
  }
}
