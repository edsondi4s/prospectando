"use server"

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction } from "@/lib/auth"
import { isLandingOrg, landingIntegrationSchema, landingScriptSchema } from "@/lib/landing"
import { logger } from "@/lib/logger"
import { checkRateLimit } from "@/lib/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"
import { uuidSchema } from "@/lib/validation"

const schema = z.object({
  orgId: uuidSchema,
  integrations: z.array(landingIntegrationSchema).max(10, "No máximo 10 ferramentas."),
  scripts: z.array(landingScriptSchema).max(10, "No máximo 10 scripts."),
  analytics: z.boolean(),
})

/**
 * Pixels, scripts e métricas da landing do LeadStudio. Só Admin da organização
 * dona da landing (LANDING_ORG_SLUG); a tabela é do service_role, então a
 * conferência acontece aqui antes de gravar.
 */
export async function saveLandingSettingsAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(schema, input)
  if (!parsed.ok) return parsed.result
  const d = parsed.data
  const ctx = await authorizeOrgAction(d.orgId, "org.manage")
  if (!ctx || !isLandingOrg(ctx.org.slug)) return failure("Você não tem permissão para esta ação.", { code: "forbidden" })
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED
  const providers = new Set(d.integrations.map((i) => i.provider))
  if (providers.size !== d.integrations.length) return failure("Cada ferramenta só pode aparecer uma vez.")

  const admin = createAdminClient()
  if (!admin) return failure("O servidor não está configurado para salvar (chave secreta do Supabase ausente).")
  const { error } = await admin.rpc("save_landing_settings", {
    p_org: ctx.org.id,
    p_actor: ctx.user.id,
    p_integrations: d.integrations,
    p_scripts: d.scripts,
    p_analytics: d.analytics,
  })
  if (error) {
    logger.error({ err: error }, "falha ao salvar configurações da landing")
    return failure("Não foi possível salvar agora. Tente de novo em instantes.")
  }
  revalidatePath("/")
  revalidatePath(`/o/${ctx.org.slug}/settings/landing`)
  return success(undefined, "Configurações da landing salvas.")
}
