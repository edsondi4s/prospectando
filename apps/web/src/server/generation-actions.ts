"use server"

import { dbErrorMessage, toDbErrorCode } from "@leadstudio/db"
import { resolveMedia } from "@leadstudio/ai/media"
import { OPENROUTER_MODEL_ID } from "@leadstudio/ai/steps"
import {
  auditSiteDocument,
  buildStarterSite,
  parseSiteDocument,
  STARTER_TEMPLATE_IDS,
  starterMediaRequest,
  visualReferenceSchema,
  type MediaLibrary,
  type StarterTemplateId,
  type VisualReference,
} from "@leadstudio/site-schema"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction } from "@/lib/auth"
import { enqueue, generatorAvailable, getGeneratorStatus } from "@/lib/generation"
import { logger } from "@/lib/logger"
import { checkRateLimit } from "@/lib/rate-limit"
import { isGeminiChoice } from "@/lib/model-choice"
import { getModelCatalog } from "@/lib/openrouter-models"
import { webStockSources } from "@/lib/stock-media"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

const FORBIDDEN = failure("Você não tem permissão para esta ação.", { code: "forbidden" })
const UNAVAILABLE = failure("O gerador de sites está indisponível no momento. Tente novamente mais tarde.", {
  code: "generator_unavailable",
})

const modelSchema = z.string().trim().regex(OPENROUTER_MODEL_ID, "Id de modelo inválido (ex.: google/gemini-2.5-flash).")

/**
 * Modelo escolhido para a geração: `gemini/<modelo>` exige o Gemini no worker;
 * os demais ids exigem o OpenRouter e são conferidos no catálogo quando ele
 * está disponível (sem catálogo, aceita o id digitado). Com a Anthropic, o
 * modelo do ambiente é usado e a escolha é ignorada.
 */
async function chooseModel(
  model: string | undefined,
  status: Awaited<ReturnType<typeof getGeneratorStatus>>,
): Promise<{ ok: true; model: string | undefined } | { ok: false; result: ActionResult<never> }> {
  if (!model || !status.online || status.choosable.length === 0) return { ok: true, model: undefined }
  const invalid = (message: string) => ({
    ok: false as const,
    result: failure("Modelo indisponível.", { code: "validation_failed", fieldErrors: { model: message } }),
  })
  if (isGeminiChoice(model)) {
    return status.choosable.includes("gemini") ? { ok: true, model } : invalid("O worker não tem GEMINI_API_KEY configurada.")
  }
  if (!status.choosable.includes("openrouter")) return invalid("O worker não tem OPENROUTER_API_KEY configurada; escolha um modelo do Gemini.")
  if (model !== "openrouter/free") {
    const catalog = await getModelCatalog()
    if (catalog && !catalog.models.some((m) => m.id === model)) {
      return invalid("Este modelo não existe no OpenRouter ou não aceita resposta estruturada.")
    }
  }
  return { ok: true, model }
}

const requestSchema = z.object({
  orgId: uuidSchema,
  leadId: uuidSchema,
  instructions: z.string().trim().max(1000, "Use no máximo 1000 caracteres.").optional(),
  /** Modelo do OpenRouter para este pedido (vazio = padrão do worker). */
  model: modelSchema.optional(),
  /** Gerada no cliente por abertura do formulário: clique duplo não cria dois jobs. */
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/),
  /** Estilo de um site de referência (só tokens do catálogo), aplicado pelo worker ao site gerado. */
  reference: visualReferenceSchema.optional(),
})

export async function requestGenerationAction(input: unknown): Promise<ActionResult<{ jobId: string; created: boolean }>> {
  const parsed = parseInput(requestSchema, input)
  if (!parsed.ok) return parsed.result
  const { orgId, leadId, instructions, model, idempotencyKey, reference } = parsed.data

  const ctx = await authorizeOrgAction(orgId, "generation.request")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("generation", ctx.user.id))) return RATE_LIMITED
  const status = await getGeneratorStatus()
  if (!generatorAvailable(status)) return UNAVAILABLE

  const choice = await chooseModel(model, status)
  if (!choice.ok) return choice.result
  const chosen = choice.model

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("request_site_generation", {
    p_org: orgId,
    p_lead: leadId,
    p_input: { ...(instructions ? { instructions } : {}), ...(chosen ? { model: chosen } : {}), ...(reference ? { reference } : {}) },
    p_idempotency_key: idempotencyKey,
  })
  const row = data?.[0]
  if (error || !row) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })

  if (row.status === "queued") await enqueue(row.job_id)
  revalidatePath(`/o/${ctx.org.slug}/leads/${leadId}`)
  return success(
    { jobId: row.job_id, created: row.created },
    row.created ? "Geração iniciada." : "Já existe uma geração em andamento para este lead.",
  )
}

const jobSchema = z.object({ orgId: uuidSchema, jobId: uuidSchema })

export async function cancelGenerationAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(jobSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "generation.request")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED

  const supabase = await createClient()
  const { error } = await supabase.rpc("cancel_generation", { p_job: parsed.data.jobId })
  if (error) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })
  revalidatePath(`/o/${ctx.org.slug}`, "layout")
  return success(undefined, "Geração cancelada.")
}

const retrySchema = jobSchema.extend({
  /** Outro modelo do OpenRouter para a nova tentativa (ausente = mantém o do job). */
  model: modelSchema.optional(),
})

export async function retryGenerationAction(input: unknown): Promise<ActionResult<{ jobId: string }>> {
  const parsed = parseInput(retrySchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "generation.request")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("generation", ctx.user.id))) return RATE_LIMITED
  const status = await getGeneratorStatus()
  if (!generatorAvailable(status)) return UNAVAILABLE

  const choice = await chooseModel(parsed.data.model, status)
  if (!choice.ok) return choice.result

  const supabase = await createClient()
  if (!parsed.data.model) {
    // Sem modelo novo, a tentativa repete o do job: confere se ele ainda serve
    // (ex.: um modelo de música escolhido antes do filtro do catálogo).
    const { data: job } = await supabase
      .from("generation_jobs")
      .select("input")
      .eq("id", parsed.data.jobId)
      .eq("organization_id", ctx.org.id)
      .maybeSingle()
    const input = job?.input
    const previous = input && typeof input === "object" && !Array.isArray(input) ? input.model : undefined
    if (typeof previous === "string" && previous) {
      const kept = await chooseModel(previous, status)
      if (!kept.ok) {
        return failure(`O modelo ${previous.slice(0, 100)} não gera texto estruturado. Use “Tentar com outro modelo” e escolha outro.`, {
          code: "validation_failed",
        })
      }
    }
  }
  const { data, error } = await supabase.rpc("retry_generation", {
    p_job: parsed.data.jobId,
    ...(choice.model ? { p_model: choice.model } : {}),
  })
  const row = data?.[0]
  if (error || !row) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })
  await enqueue(row.job_id)
  revalidatePath(`/o/${ctx.org.slug}`, "layout")
  return success(
    { jobId: row.job_id },
    choice.model
      ? `Geração retomada com ${choice.model}, a partir da última etapa concluída.`
      : "Geração retomada a partir da última etapa concluída.",
  )
}

/**
 * Fotos/vídeo dos bancos licenciados para o modelo pronto; sem chave ou com
 * falha, segue com placeholders.
 */
async function starterMedia(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
  lead: Parameters<typeof starterMediaRequest>[0],
  templateId: StarterTemplateId,
  reference?: VisualReference,
): Promise<MediaLibrary | undefined> {
  const sources = webStockSources()
  if (sources.length === 0) return undefined
  try {
    return await resolveMedia(sources, starterMediaRequest(lead, templateId, reference), {
      orgId,
      onWarning: (message, err) => logger.warn({ err }, message),
    })
  } catch (err) {
    logger.warn({ err }, "fotos do modelo pronto indisponíveis")
    return undefined
  }
}

const starterSchema = z.object({
  orgId: uuidSchema,
  leadId: uuidSchema,
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/),
  /** Modelo visual escolhido na galeria (padrão: essencial). */
  templateId: z.enum(STARTER_TEMPLATE_IDS).default("essencial"),
  /** Estilo lido de um site de referência (só tokens do catálogo); substitui o modelo. */
  reference: visualReferenceSchema.optional(),
})

/**
 * Site por modelo pronto: montado aqui, sem IA, fila ou worker, a partir dos
 * dados reais do lead (lidos com a sessão do usuário, sob RLS). O documento é
 * validado e auditado antes de ser gravado; erros de auditoria bloqueiam.
 */
export async function createStarterSiteAction(input: unknown): Promise<ActionResult<{ jobId: string; prototypeId: string }>> {
  const parsed = parseInput(starterSchema, input)
  if (!parsed.ok) return parsed.result
  const { orgId, leadId, idempotencyKey, templateId, reference } = parsed.data

  const ctx = await authorizeOrgAction(orgId, "generation.request")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("generation", ctx.user.id))) return RATE_LIMITED

  const supabase = await createClient()
  const { data: lead } = await supabase
    .from("leads")
    .select("name, category, niche, phone_display, email, address, city, state, rating, ratings_count")
    .eq("organization_id", orgId)
    .eq("id", leadId)
    .is("deleted_at", null)
    .maybeSingle()
  if (!lead) return failure("Lead não encontrado.", { code: "not_found" })

  const media = await starterMedia(supabase, orgId, lead, templateId, reference)
  const checked = parseSiteDocument(JSON.parse(JSON.stringify(buildStarterSite(lead, undefined, media, templateId, reference))))
  if (!checked.ok) {
    logger.error({ leadId, issues: checked.issues }, "modelo pronto gerou documento inválido")
    return failure("Não foi possível montar o site a partir do modelo.", { code: "validation_failed" })
  }
  const audit = auditSiteDocument(checked.document)
  if (audit.issues.some((i) => i.severity === "error")) {
    logger.error({ leadId, issues: audit.issues }, "modelo pronto reprovado na auditoria")
    return failure("Não foi possível montar o site a partir do modelo.", { code: "validation_failed" })
  }

  const { data, error } = await supabase.rpc("create_template_prototype", {
    p_org: orgId,
    p_lead: leadId,
    p_document: JSON.parse(JSON.stringify(checked.document)),
    p_audit: JSON.parse(JSON.stringify(audit)),
    p_idempotency_key: idempotencyKey,
  })
  const row = data?.[0]
  if (error || !row) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })

  revalidatePath(`/o/${ctx.org.slug}`, "layout")
  return success({ jobId: row.job_id, prototypeId: row.prototype_id }, row.created ? "Site criado a partir do modelo." : "Este site já foi criado.")
}
