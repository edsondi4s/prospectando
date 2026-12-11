"use server"

import { randomBytes, randomUUID } from "node:crypto"
import { phoneToE164 } from "@leadstudio/core/contact"
import { resolveMedia } from "@leadstudio/ai/media"
import { auditSiteDocument, buildStarterSite, parseSiteDocument, STARTER_TEMPLATE_IDS, starterMediaRequest, type MediaLibrary, type StarterLead, type StarterTemplateId } from "@leadstudio/site-schema"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { serverEnv } from "@/lib/env"
import { logger } from "@/lib/logger"
import { checkRateLimit } from "@/lib/rate-limit"
import { encryptShareToken, shareKey } from "@/lib/share-token"
import { webStockSources } from "@/lib/stock-media"
import { createAdminClient } from "@/lib/supabase/admin"

/** Versão do texto de consentimento mostrado no formulário (LGPD). */
const CONSENT_VERSION = "2026-12"

const optional = (max: number, message: string) => z.string().trim().max(max, message).default("")

const intakeSchema = z.object({
  slug: z.string().trim().min(1).max(80).regex(/^[a-z0-9-]+$/),
  /** Campo escondido: pessoas não preenchem, robôs costumam preencher. */
  website: z.string().max(0).default(""),
  /** Quando o formulário foi aberto (ms): envio rápido demais é de robô. */
  startedAt: z.number().int().positive(),
  name: z.string().trim().min(2, "Informe o nome do negócio.").max(120, "Use no máximo 120 caracteres."),
  niche: z.string().trim().min(2, "Escolha o tipo de negócio.").max(80, "Use no máximo 80 caracteres."),
  slogan: optional(200, "Use no máximo 200 caracteres."),
  about: optional(600, "Use no máximo 600 caracteres."),
  services: z.array(z.string().trim().max(80, "Use no máximo 80 caracteres.")).max(8).default([]),
  city: z.string().trim().min(2, "Informe a cidade.").max(120),
  state: z.string().trim().regex(/^[A-Za-z]{2}$/, "Use a sigla do estado (ex.: CE)."),
  address: optional(400, "Use no máximo 400 caracteres."),
  phone: z.string().trim().max(30),
  email: z.union([z.literal(""), z.email("E-mail inválido.").max(254)]).default(""),
  templateId: z.enum(STARTER_TEMPLATE_IDS),
  consent: z.literal(true, { error: "É preciso aceitar para continuar." }),
})

export type IntakeInput = z.input<typeof intakeSchema>

/** Telefone do Brasil com DDD → +55… e "(85) 99999-0000". */
function brazilPhone(raw: string): { e164: string; display: string } | null {
  const digits = raw.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "")
  if (digits.length !== 10 && digits.length !== 11) return null
  const e164 = phoneToE164(digits)
  if (!e164) return null
  const display = digits.length === 11 ? `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}` : `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`
  return { e164, display }
}

async function media(lead: StarterLead, templateId: StarterTemplateId): Promise<MediaLibrary | undefined> {
  const sources = webStockSources()
  if (sources.length === 0) return undefined
  try {
    return await resolveMedia(sources, starterMediaRequest(lead, templateId), { orgId: "", onWarning: (message, err) => logger.warn({ err }, message) })
  } catch (err) {
    logger.warn({ err }, "fotos do formulário público indisponíveis")
    return undefined
  }
}

/**
 * Formulário público "Crie seu site": monta o site pelo modelo pronto com os
 * dados informados e cria lead + protótipo + link de prévia. Devolve o
 * caminho da prévia, onde o cliente começa o teste grátis.
 */
export async function submitIntakeAction(input: unknown): Promise<ActionResult<{ previewPath: string }>> {
  const parsed = parseInput(intakeSchema, input)
  if (!parsed.ok) return parsed.result
  const d = parsed.data
  // Robôs: campo escondido preenchido ou envio em menos de 5 segundos.
  if (d.website || Date.now() - d.startedAt < 5_000) return failure("Não foi possível enviar agora. Tente novamente.", { code: "rejected" })

  const phone = brazilPhone(d.phone)
  if (!phone) return failure("Revise os campos destacados.", { fieldErrors: { phone: "Informe um WhatsApp com DDD." } })
  const services = d.services.filter(Boolean)
  if (services.length === 1) return failure("Revise os campos destacados.", { fieldErrors: { services: "Informe pelo menos dois serviços ou deixe em branco." } })

  if (!(await checkRateLimit("intake", d.slug))) return RATE_LIMITED

  const admin = createAdminClient()
  const key = shareKey(serverEnv().SHARE_LINK_KEY)
  if (!admin || !key) {
    logger.error("formulário público sem SUPABASE_SECRET_KEY ou SHARE_LINK_KEY")
    return failure("O formulário está indisponível no momento. Tente mais tarde.", { code: "unavailable" })
  }

  const { data: form } = await admin.rpc("public_intake_form", { p_slug: d.slug })
  if (!form) return failure("Este formulário não está disponível.", { code: "not_found" })

  const lead: StarterLead = {
    name: d.name,
    niche: d.niche,
    category: d.niche,
    phone_display: phone.display,
    email: d.email || null,
    address: d.address || null,
    city: d.city,
    state: d.state.toUpperCase(),
    slogan: d.slogan || null,
    about: d.about || null,
    services,
  }
  const library = await media(lead, d.templateId)
  const checked = parseSiteDocument(JSON.parse(JSON.stringify(buildStarterSite(lead, undefined, library, d.templateId))))
  if (!checked.ok) {
    logger.error({ issues: checked.issues }, "formulário público gerou documento inválido")
    return failure("Não foi possível montar o site. Revise os textos e tente novamente.", { code: "validation_failed" })
  }
  const audit = auditSiteDocument(checked.document)
  if (audit.issues.some((i) => i.severity === "error")) {
    logger.error({ issues: audit.issues }, "formulário público reprovado na auditoria")
    return failure("Não foi possível montar o site. Revise os textos e tente novamente.", { code: "validation_failed" })
  }

  const token = randomBytes(32).toString("hex")
  const linkId = randomUUID()
  const { error } = await admin.rpc("public_intake_submit", {
    p_slug: d.slug,
    p_lead: {
      name: d.name,
      niche: d.niche,
      category: d.niche,
      phone_e164: phone.e164,
      phone_display: phone.display,
      email: d.email,
      address: d.address,
      city: d.city,
      state: d.state.toUpperCase(),
    },
    p_document: JSON.parse(JSON.stringify(checked.document)),
    p_audit: JSON.parse(JSON.stringify(audit)),
    p_link_id: linkId,
    p_token: token,
    p_ciphertext: encryptShareToken(token, linkId, key),
    p_consent: { accepted: true, version: CONSENT_VERSION },
  })
  if (error) {
    if (error.hint === "rate_limited") return RATE_LIMITED
    if (error.hint === "not_found") return failure("Este formulário não está disponível.", { code: "not_found" })
    logger.error({ err: error }, "falha ao registrar o formulário público")
    return failure("Não foi possível criar o site agora. Tente novamente em instantes.")
  }
  return success({ previewPath: `/p/${token}` }, "Seu site está pronto!")
}
