"use server"

import type { VisualReference } from "@leadstudio/site-schema"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction } from "@/lib/auth"
import { logger } from "@/lib/logger"
import { checkRateLimit } from "@/lib/rate-limit"
import { fetchReference, ReferenceError } from "@/lib/reference/fetch-reference"
import { uuidSchema } from "@/lib/validation"

const analyzeSchema = z.object({
  orgId: uuidSchema,
  url: z.string().trim().min(4, "Informe o endereço do site.").max(500, "Endereço longo demais."),
})

export interface ReferenceResult {
  reference: VisualReference
  /** Endereço lido (após redirecionamentos), para mostrar ao usuário. */
  url: string
  notes: string[]
  warnings: string[]
}

/**
 * Lê o site de referência (uma página pública, respeitando o robots.txt) e
 * devolve o estilo como tokens do catálogo. Nada é gravado aqui: a referência
 * só é usada quando o usuário cria o site.
 */
export async function analyzeReferenceAction(input: unknown): Promise<ActionResult<ReferenceResult>> {
  const parsed = parseInput(analyzeSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "generation.request")
  if (!ctx) return failure("Você não tem permissão para esta ação.", { code: "forbidden" })
  if (!(await checkRateLimit("reference", ctx.user.id))) return RATE_LIMITED

  try {
    const result = await fetchReference(parsed.data.url)
    logger.info({ host: result.url.hostname, org: ctx.org.id }, "referência visual lida")
    return success({ reference: result.reference, url: result.url.href, notes: result.notes, warnings: result.warnings })
  } catch (err) {
    if (err instanceof ReferenceError) {
      return failure(err.message, { code: "validation_failed", fieldErrors: { url: err.message } })
    }
    logger.error({ err }, "falha ao ler referência visual")
    return failure("Não foi possível ler este site.")
  }
}
