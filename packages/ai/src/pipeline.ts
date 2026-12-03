import type { AuditResult, MediaLibrary, SiteDocument } from "@leadstudio/site-schema"
import type { MediaRequest } from "./media"
import type { z } from "zod"
import { composeDocument, mediaRequestFor, validateDocument } from "./compose"
import { GenerationError } from "./errors"
import { jobGuidelinesSchema } from "./guidelines"
import { costMicros } from "./pricing"
import { ACTIVE_PROMPTS, promptHash, promptId, renderPrompt, type PromptDefinition } from "./prompts"
import { LLMError, type LLMProvider, type StructuredResponse } from "./provider"
import {
  generationInputSchema,
  leadContextSchema,
  LLM_STEPS,
  type GenerationStep,
  type LlmStep,
  type PipelineState,
  type StepOutput,
} from "./steps"

/** Registro de uma chamada ao LLM (vai para ai_generations + usage_records). */
export interface AiCallRecord {
  step: LlmStep
  attempt: number
  provider: string
  model: string
  prompt_id: string
  prompt_version: number
  prompt_hash: string
  input_tokens: number
  output_tokens: number
  cache_read_tokens: number
  cost_micros: number
  latency_ms: number
  stop_reason: string
  output: unknown
  validation_errors: string[] | null
}

export interface PipelineDeps {
  provider: LLMProvider
  /** Salva a saída da etapa e devolve o status atual do job (detecta cancelamento). */
  checkpoint(step: GenerationStep, output: unknown): Promise<string>
  recordCall(call: AiCallRecord): Promise<void>
  budgetOk(): Promise<boolean>
  /** Persiste protótipo + páginas + versão 1 e conclui o job; devolve o id do protótipo. */
  persist(document: SiteDocument): Promise<string>
  newId?: (() => string) | undefined
  signal?: AbortSignal | undefined
  /** Tentativas de reparo por etapa quando a saída não valida (padrão 2). */
  maxRepairs?: number | undefined
  onStep?: ((step: GenerationStep, phase: "start" | "resume" | "done") => void) | undefined
  /**
   * Busca fotos/vídeo de banco licenciado para as imagens do site (opcional).
   * Deve ser "melhor esforço": sem resultado, o site usa placeholders.
   */
  media?: ((request: MediaRequest, signal?: AbortSignal) => Promise<MediaLibrary>) | undefined
}

/** Contexto do job (worker_generation_context). */
export interface PipelineContext {
  jobId: string
  organizationName: string
  lead: unknown
  input: unknown
  /** Cópia das diretrizes da agência (generation_jobs.guidelines). */
  guidelines?: unknown
  /** Checkpoints já salvos: { etapa: { output } }. */
  steps: Record<string, { output?: unknown } | undefined>
}

export interface PipelineResult {
  prototypeId: string
  document: SiteDocument
  audit: AuditResult
}

const MAX_ISSUES = 30

function zodIssues(error: z.ZodError): string[] {
  return error.issues.slice(0, MAX_ISSUES).map((i) => `${i.path.map(String).join(".") || "(raiz)"}: ${i.message}`)
}

function validateOutput<S extends LlmStep>(
  def: PromptDefinition<S>,
  value: unknown,
  state: PipelineState,
): { ok: true; output: StepOutput<S> } | { ok: false; issues: string[] } {
  const parsed = def.schema.safeParse(value)
  if (!parsed.success) return { ok: false, issues: zodIssues(parsed.error) }
  const output = parsed.data as StepOutput<S>
  const issues = def.check?.(output, state) ?? []
  return issues.length > 0 ? { ok: false, issues: issues.slice(0, MAX_ISSUES) } : { ok: true, output }
}

function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) as unknown }
  } catch {
    return { ok: false }
  }
}

function assertRunning(status: string): void {
  if (status === "canceled") throw new GenerationError("canceled", "Geração cancelada pelo usuário.")
  if (status !== "running") throw new GenerationError("canceled", `Job não está mais em execução (${status}).`)
}

async function runLlmStep<S extends LlmStep>(def: PromptDefinition<S>, state: PipelineState, deps: PipelineDeps): Promise<StepOutput<S>> {
  const { system, user } = renderPrompt(def, state)
  const hash = promptHash(def as PromptDefinition<LlmStep>)
  const maxAttempts = 1 + (deps.maxRepairs ?? 2)
  let repair: { previousOutput: string; issues: string[] } | undefined

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let response: StructuredResponse
    try {
      response = await deps.provider.generate({
        system,
        user,
        schema: def.schema,
        effort: def.effort,
        maxTokens: def.maxTokens,
        repair,
        signal: deps.signal,
      })
    } catch (err) {
      if (err instanceof LLMError) {
        if (err.code === "auth") throw new GenerationError("llm_auth", err.message, false, { cause: err })
        if (err.code === "invalid_request") throw new GenerationError("internal", err.message, false, { cause: err })
        throw new GenerationError("llm_unavailable", err.message, err.retryable, { cause: err })
      }
      throw err
    }

    const record = (output: unknown, issues: string[] | null) =>
      deps.recordCall({
        step: def.step,
        attempt,
        provider: deps.provider.id,
        model: response.model,
        prompt_id: promptId(def as PromptDefinition<LlmStep>),
        prompt_version: def.version,
        prompt_hash: hash,
        input_tokens: response.usage.inputTokens + response.usage.cacheWriteTokens,
        output_tokens: response.usage.outputTokens,
        cache_read_tokens: response.usage.cacheReadTokens,
        cost_micros: response.costMicros ?? costMicros(response.model, response.usage),
        latency_ms: Math.round(response.latencyMs),
        stop_reason: response.stopReason,
        output,
        validation_errors: issues,
      })

    if (response.stopReason === "refusal") {
      await record(null, null)
      throw new GenerationError("llm_refusal", `O modelo recusou a etapa ${def.step}.`)
    }
    if (response.stopReason === "max_tokens") {
      await record({ raw: response.text.slice(0, 20_000) }, ["Resposta interrompida (limite de tokens)."])
      throw new GenerationError("llm_truncated", `Resposta truncada na etapa ${def.step}.`)
    }

    const json = parseJson(response.text)
    const result = json.ok ? validateOutput(def, json.value, state) : { ok: false as const, issues: ["A resposta não é um JSON válido."] }
    if (result.ok) {
      await record(result.output, null)
      return result.output
    }
    await record(json.ok ? json.value : { raw: response.text.slice(0, 20_000) }, result.issues)
    repair = { previousOutput: response.text.slice(0, 60_000), issues: result.issues }
  }
  throw new GenerationError("llm_invalid_output", `A etapa ${def.step} não produziu saída válida após ${maxAttempts} tentativas.`)
}

/**
 * Executa (ou retoma) o pipeline de 10 etapas. Etapas com checkpoint válido
 * são reaproveitadas; o orçamento é verificado antes de cada chamada de LLM e
 * o cancelamento é detectado a cada checkpoint.
 */
export async function runGeneration(ctx: PipelineContext, deps: PipelineDeps): Promise<PipelineResult> {
  const lead = leadContextSchema.safeParse(ctx.lead)
  if (!lead.success) throw new GenerationError("lead_missing", "Lead da geração não encontrado ou inválido.")
  const input = generationInputSchema.safeParse(ctx.input ?? {})
  const state: PipelineState = {
    lead: lead.data,
    organizationName: ctx.organizationName,
    input: input.success ? input.data : {},
  }
  const guidelines = jobGuidelinesSchema.safeParse(ctx.guidelines ?? [])
  if (!guidelines.success) throw new GenerationError("internal", "Diretrizes copiadas no job são inválidas.")
  if (guidelines.data.length > 0) state.guidelines = guidelines.data

  for (const step of LLM_STEPS) {
    const def = ACTIVE_PROMPTS[step] as PromptDefinition<LlmStep>
    const saved = ctx.steps[step]?.output
    if (saved !== undefined) {
      const reused = validateOutput(def, saved, state)
      if (reused.ok) {
        Object.assign(state, { [step]: reused.output })
        deps.onStep?.(step, "resume")
        continue
      }
    }
    deps.onStep?.(step, "start")
    if (!(await deps.budgetOk())) throw new GenerationError("budget_exceeded", "Orçamento mensal de IA atingido.")
    const output = await runLlmStep(def, state, deps)
    Object.assign(state, { [step]: output })
    assertRunning(await deps.checkpoint(step, output))
    deps.onStep?.(step, "done")
  }

  // Composição e validação são determinísticas e baratas: sempre recalculadas.
  deps.onStep?.("composition", "start")
  let media: MediaLibrary | undefined
  if (deps.media) {
    try {
      media = await deps.media(mediaRequestFor(state), deps.signal)
    } catch {
      media = undefined
    }
  }
  const candidate = composeDocument(state, deps.newId, media)
  let nodes = 0
  const count = (n: { children?: unknown[] | undefined }): void => {
    nodes++
    for (const c of n.children ?? []) count(c as { children?: unknown[] })
  }
  candidate.pages.forEach((p) => count(p.root))
  const mediaSummary = media ? { images: Object.keys(media.images).length, video: Boolean(media.heroVideo) } : null
  assertRunning(await deps.checkpoint("composition", { pages: candidate.pages.length, nodes, media: mediaSummary }))
  deps.onStep?.("composition", "done")

  deps.onStep?.("validation", "start")
  const { document, audit } = validateDocument(candidate)
  assertRunning(await deps.checkpoint("validation", { score: audit.score, issues: audit.issues }))
  deps.onStep?.("validation", "done")

  deps.onStep?.("persist", "start")
  const prototypeId = await deps.persist(document)
  deps.onStep?.("persist", "done")
  return { prototypeId, document, audit }
}
