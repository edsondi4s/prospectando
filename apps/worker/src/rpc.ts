import type { AiCallRecord, GenerationStep } from "@leadstudio/ai"
import type { SiteDocument } from "@leadstudio/site-schema"
import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { z } from "zod"

/** Operações do worker sobre o banco (RPCs worker_* concedidas só a service_role). */
export interface WorkerRpc {
  claim(jobId: string, staleAfterSeconds: number): Promise<{ attempts: number } | null>
  context(jobId: string): Promise<GenerationContextRow | null>
  checkpoint(jobId: string, step: GenerationStep, output: unknown): Promise<string>
  heartbeat(jobId: string): Promise<string | null>
  recordCall(jobId: string, call: AiCallRecord): Promise<void>
  budgetOk(organizationId: string): Promise<boolean>
  persist(jobId: string, document: SiteDocument): Promise<string>
  fail(jobId: string, code: string, message: string): Promise<void>
  release(jobId: string, code: string): Promise<void>
  orphans(staleAfterSeconds: number, limit: number): Promise<string[]>
}

const contextSchema = z.object({
  job: z.object({
    id: z.uuid(),
    organization_id: z.uuid(),
    status: z.string(),
    steps: z.record(z.string(), z.object({ output: z.unknown().optional() }).loose()).default({}),
    input: z.unknown(),
    guidelines: z.unknown().optional(),
    attempts: z.number().int(),
    prototype_id: z.uuid().nullable(),
  }),
  lead: z.record(z.string(), z.unknown()).nullable(),
  organization: z.object({ name: z.string() }),
})
export type GenerationContextRow = z.infer<typeof contextSchema>

class RpcError extends Error {
  constructor(fn: string, message: string) {
    super(`${fn}: ${message}`)
    this.name = "RpcError"
  }
}

export function createWorkerRpc(url: string, secretKey: string): WorkerRpc {
  const db: SupabaseClient = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
  const call = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
    const { data, error } = await db.rpc(fn, args)
    if (error) throw new RpcError(fn, error.message)
    return data as unknown
  }

  return {
    async claim(jobId, staleAfterSeconds) {
      const row = (await call("worker_claim_generation", { p_job: jobId, p_stale_after_seconds: staleAfterSeconds })) as {
        id: string | null
        attempts: number
      } | null
      return row?.id ? { attempts: row.attempts } : null
    },
    async context(jobId) {
      const raw = await call("worker_generation_context", { p_job: jobId })
      return raw ? contextSchema.parse(raw) : null
    },
    async checkpoint(jobId, step, output) {
      return String(await call("worker_checkpoint_generation", { p_job: jobId, p_step: step, p_output: output }))
    },
    async heartbeat(jobId) {
      const st = await call("worker_heartbeat_generation", { p_job: jobId })
      return typeof st === "string" ? st : null
    },
    async recordCall(jobId, rec) {
      await call("worker_record_ai_call", { p_job: jobId, p_call: rec })
    },
    async budgetOk(organizationId) {
      return (await call("worker_ai_budget_ok", { p_org: organizationId })) === true
    },
    async persist(jobId, document) {
      return String(await call("worker_persist_prototype", { p_job: jobId, p_document: document }))
    },
    async fail(jobId, code, message) {
      await call("worker_fail_generation", { p_job: jobId, p_error_code: code, p_error_message: message })
    },
    async release(jobId, code) {
      await call("worker_release_generation", { p_job: jobId, p_error_code: code })
    },
    async orphans(staleAfterSeconds, limit) {
      const rows = (await call("worker_orphan_generations", { p_stale_after_seconds: staleAfterSeconds, p_limit: limit })) as
        | { job_id: string }[]
        | null
      return (rows ?? []).map((r) => r.job_id)
    },
  }
}
