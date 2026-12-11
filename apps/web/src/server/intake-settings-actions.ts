"use server"

import { dbErrorMessage } from "@leadstudio/db"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction } from "@/lib/auth"
import { checkRateLimit } from "@/lib/rate-limit"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

const schema = z.object({
  orgId: uuidSchema,
  enabled: z.boolean(),
  planId: uuidSchema.nullable(),
  headline: z.string().trim().max(120, "Use no máximo 120 caracteres."),
  intro: z.string().trim().max(400, "Use no máximo 400 caracteres."),
})

/** Liga/desliga o formulário público "Crie seu site" e escolhe o plano oferecido. */
export async function saveIntakeFormAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(schema, input)
  if (!parsed.ok) return parsed.result
  const d = parsed.data
  const ctx = await authorizeOrgAction(d.orgId, "billing.read")
  if (!ctx) return failure("Você não tem permissão para esta ação.", { code: "forbidden" })
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED
  if (d.enabled && !d.planId) return failure("Escolha o plano oferecido no formulário.", { fieldErrors: { planId: "Escolha um plano." } })

  const supabase = await createClient()
  const { error } = await supabase.rpc("save_intake_form", { p_org: d.orgId, p_enabled: d.enabled, p_plan: d.planId, p_headline: d.headline, p_intro: d.intro })
  if (error) return failure(dbErrorMessage(error))
  revalidatePath(`/o/${ctx.org.slug}/settings/intake`)
  return success(undefined, d.enabled ? "Formulário ativo." : "Formulário salvo.")
}
