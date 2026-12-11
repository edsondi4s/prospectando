import "server-only"

import { INTEGRATION_PROVIDERS, SCRIPT_MAX_BYTES, SCRIPT_PLACEMENTS, validIntegrationId } from "@leadstudio/site-schema"
import { z } from "zod"
import { serverEnv } from "@/lib/env"
import { logger } from "@/lib/logger"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Configurações da landing page do LeadStudio ("/"). Ficam numa tabela só do
 * service_role: quem lê e grava é o servidor, depois de conferir que o usuário
 * é Admin da organização dona da landing (LANDING_ORG_SLUG).
 */

export const landingIntegrationSchema = z
  .object({ provider: z.enum(INTEGRATION_PROVIDERS), id: z.string().trim().min(1).max(40) })
  .refine((v) => validIntegrationId(v.provider, v.id), "ID inválido para essa ferramenta.")

export const landingScriptSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1, "Informe um nome.").max(80),
  placement: z.enum(SCRIPT_PLACEMENTS),
  content: z.string().min(1, "O script está vazio.").max(SCRIPT_MAX_BYTES, "Script maior que 20 mil caracteres."),
  enabled: z.boolean(),
})

export type LandingIntegration = z.infer<typeof landingIntegrationSchema>
export type LandingScript = z.infer<typeof landingScriptSchema>
export interface LandingSettings {
  integrations: LandingIntegration[]
  scripts: LandingScript[]
  analytics: boolean
  updatedAt: string | null
}

const EMPTY: LandingSettings = { integrations: [], scripts: [], analytics: true, updatedAt: null }

function parseList<T>(raw: unknown, schema: z.ZodType<T>): T[] {
  if (!Array.isArray(raw)) return []
  return raw.flatMap((item) => {
    const parsed = schema.safeParse(item)
    return parsed.success ? [parsed.data] : []
  })
}

/** Slug da organização dona da landing (ou null, se não configurado). */
export function landingOrgSlug(): string | null {
  return serverEnv().LANDING_ORG_SLUG ?? null
}

export function isLandingOrg(slug: string): boolean {
  return landingOrgSlug() === slug
}

export async function loadLandingSettings(): Promise<LandingSettings> {
  const admin = createAdminClient()
  if (!admin) return EMPTY
  const { data, error } = await admin.from("landing_settings").select("integrations, scripts, analytics, updated_at").maybeSingle()
  if (error) {
    logger.warn({ err: error }, "falha ao ler configurações da landing")
    return EMPTY
  }
  if (!data) return EMPTY
  return {
    integrations: parseList(data.integrations, landingIntegrationSchema),
    scripts: parseList(data.scripts, landingScriptSchema),
    analytics: data.analytics,
    updatedAt: data.updated_at,
  }
}

export interface LandingPlan {
  id: string
  name: string
  description: string
  amountCents: number
  setupFeeCents: number
  trialDays: number
  currency: string
  interval: string
}

/** Planos ativos da organização dona da landing (seção de preços). */
export async function loadLandingPlans(): Promise<LandingPlan[]> {
  const slug = landingOrgSlug()
  const admin = createAdminClient()
  if (!slug || !admin) return []
  const { data: org } = await admin.from("organizations").select("id").eq("slug", slug).maybeSingle()
  if (!org) return []
  const { data, error } = await admin
    .from("billing_plans")
    .select("id, name, description, amount_cents, setup_fee_cents, trial_days, currency, billing_interval")
    .eq("organization_id", org.id)
    .eq("active", true)
    .order("amount_cents", { ascending: true })
    .limit(6)
  if (error) {
    logger.warn({ err: error }, "falha ao ler planos da landing")
    return []
  }
  return (data ?? []).map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    amountCents: p.amount_cents,
    setupFeeCents: p.setup_fee_cents,
    trialDays: p.trial_days,
    currency: p.currency,
    interval: p.billing_interval,
  }))
}
