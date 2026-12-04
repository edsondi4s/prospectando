"use server"

import { dbErrorMessage } from "@leadstudio/db"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction } from "@/lib/auth"
import { logger } from "@/lib/logger"
import { checkRateLimit } from "@/lib/rate-limit"
import { SITE_ASSETS_BUCKET } from "@/lib/site-assets"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

const deleteSchema = z.object({
  orgId: uuidSchema,
  prototypeIds: z.array(uuidSchema).min(1, "Selecione ao menos um protótipo.").max(100, "Selecione até 100 protótipos por vez."),
})

/**
 * Exclui um ou mais protótipos (páginas, versões, links, imagens, pixels e
 * scripts). O lead continua. Só Admin/Gerente (checado aqui e no banco).
 */
export async function deletePrototypesAction(input: unknown): Promise<ActionResult<{ count: number }>> {
  const parsed = parseInput(deleteSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "prototypes.delete")
  if (!ctx) return failure("Você não tem permissão para esta ação.", { code: "forbidden" })
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("delete_prototypes", { p_org: parsed.data.orgId, p_prototypes: parsed.data.prototypeIds })
  if (error) return failure(dbErrorMessage(error))
  const row = data[0]
  if (!row) return failure("Protótipo não encontrado.", { code: "not_found" })
  for (let i = 0; i < row.asset_paths.length; i += 500) {
    const { error: storageError } = await supabase.storage.from(SITE_ASSETS_BUCKET).remove(row.asset_paths.slice(i, i + 500))
    if (storageError) logger.warn({ err: storageError, count: row.asset_paths.length }, "imagens dos protótipos excluídos não removidas")
  }
  revalidatePath(`/o/${ctx.org.slug}`, "layout")
  return success({ count: row.prototypes }, row.prototypes === 1 ? "Protótipo excluído." : `${String(row.prototypes)} protótipos excluídos.`)
}
