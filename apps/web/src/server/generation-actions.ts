"use server"

import { dbErrorMessage, toDbErrorCode } from "@leadstudio/db"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction } from "@/lib/auth"
import { enqueue, generatorAvailable, getGeneratorStatus } from "@/lib/generation"
import { checkRateLimit } from "@/lib/rate-limit"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

const FORBIDDEN = failure("Você não tem permissão para esta ação.", { code: "forbidden" })
const UNAVAILABLE = failure("O gerador de sites está indisponível no momento. Tente novamente mais tarde.", {
  code: "generator_unavailable",
})

const requestSchema = z.object({
  orgId: uuidSchema,
  leadId: uuidSchema,
  instructions: z.string().trim().max(1000, "Use no máximo 1000 caracteres.").optional(),
  /** Gerada no cliente por abertura do formulário: clique duplo não cria dois jobs. */
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/),
})

export async function requestGenerationAction(input: unknown): Promise<ActionResult<{ jobId: string; created: boolean }>> {
  const parsed = parseInput(requestSchema, input)
  if (!parsed.ok) return parsed.result
  const { orgId, leadId, instructions, idempotencyKey } = parsed.data

  const ctx = await authorizeOrgAction(orgId, "generation.request")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("generation", ctx.user.id))) return RATE_LIMITED
  if (!generatorAvailable(await getGeneratorStatus())) return UNAVAILABLE

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("request_site_generation", {
    p_org: orgId,
    p_lead: leadId,
    p_input: instructions ? { instructions } : {},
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

export async function retryGenerationAction(input: unknown): Promise<ActionResult<{ jobId: string }>> {
  const parsed = parseInput(jobSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "generation.request")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("generation", ctx.user.id))) return RATE_LIMITED
  if (!generatorAvailable(await getGeneratorStatus())) return UNAVAILABLE

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("retry_generation", { p_job: parsed.data.jobId })
  const row = data?.[0]
  if (error || !row) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })
  await enqueue(row.job_id)
  revalidatePath(`/o/${ctx.org.slug}`, "layout")
  return success({ jobId: row.job_id }, "Geração retomada a partir da última etapa concluída.")
}
