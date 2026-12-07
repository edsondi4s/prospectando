import { applyVisualReference, type AuditResult, type MediaLibrary, type SiteDocument } from "@leadstudio/site-schema"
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

type Validation<S extends LlmStep> =
  | { ok: true; output: StepOutput<S> }
  | { ok: false; issues: string[]; /** Saída válida no schema, reprovada só nas regras da etapa. */ soft?: StepOutput<S> }

function validateOutput<S extends LlmStep>(def: PromptDefinition<S>, value: unknown, state: PipelineState): Validation<S> {
  const parsed = def.schema.safeParse(value)
  if (!parsed.success) return { ok: false, issues: zodIssues(parsed.error) }
  const output = parsed.data as StepOutput<S>
  const issues = def.check?.(output, state) ?? []
  return issues.length > 0 ? { ok: false, issues: issues.slice(0, MAX_ISSUES), soft: output } : { ok: true, output }
}

type Json = Record<string, unknown> | unknown[]
const isContainer = (v: unknown): v is Json => typeof v === "object" && v !== null

function at(root: unknown, path: PropertyKey[]): unknown {
  let cur = root
  for (const key of path) {
    if (!isContainer(cur)) return undefined
    cur = (cur as Record<PropertyKey, unknown>)[key]
  }
  return cur
}

/** Corta no último espaço antes do limite (texto não termina no meio da palavra). */
function truncateText(text: string, max: number): string {
  const chars = [...text]
  if (chars.length <= max) return text
  const cut = chars.slice(0, max).join("")
  const space = cut.lastIndexOf(" ")
  return (space >= max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:–—-]+$/u, "")
}

/**
 * Corrige erros mecânicos de formato antes de validar: textos e listas acima do
 * limite são encurtados e chaves fora do schema são removidas. Não inventa
 * conteúdo: só reduz o que o modelo escreveu. Devolve o valor ajustado e quantas
 * correções foram feitas.
 */
export function fitToSchema(schema: z.ZodType, value: unknown, rounds = 4): { value: unknown; fixes: number } {
  if (!isContainer(value)) return { value, fixes: 0 }
  const copy = structuredClone(value)
  let fixes = 0
  for (let round = 0; round < rounds; round++) {
    const parsed = schema.safeParse(copy)
    if (parsed.success) break
    let changed = false
    for (const issue of parsed.error.issues) {
      const parentPath = issue.path.slice(0, -1)
      const key = issue.path[issue.path.length - 1]
      if (issue.code === "too_big" && key !== undefined && typeof issue.maximum === "number") {
        const parent = at(copy, parentPath)
        if (!isContainer(parent)) continue
        const target = parent as Record<PropertyKey, unknown>
        const current = target[key]
        const max = Number(issue.maximum)
        if (issue.origin === "string" && typeof current === "string") {
          target[key] = truncateText(current, max)
          changed = true
          fixes++
        } else if (issue.origin === "array" && Array.isArray(current)) {
          target[key] = current.slice(0, max)
          changed = true
          fixes++
        }
      } else if (issue.code === "unrecognized_keys") {
        const obj = at(copy, issue.path)
        if (!isContainer(obj) || Array.isArray(obj)) continue
        for (const k of issue.keys) Reflect.deleteProperty(obj, k)
        changed = true
        fixes++
      }
    }
    if (!changed) break
  }
  return { value: copy, fixes }
}

/** JSON.parse tolerante: aceita BOM e vírgula sobrando antes de } ou ]. */
export function parseJson(text: string): { ok: true; value: unknown } | { ok: false } {
  const body = text.replace(/^\uFEFF/, "").trim()
  try {
    return { ok: true, value: JSON.parse(body) as unknown }
  } catch {
    try {
      return { ok: true, value: JSON.parse(body.replace(/,(\s*[}\]])/g, "$1")) as unknown }
    } catch {
      return { ok: false }
    }
  }
}

function assertRunning(status: string): void {
  if (status === "canceled") throw new GenerationError("canceled", "Geração cancelada pelo usuário.")
  if (status !== "running") throw new GenerationError("canceled", `Job não está mais em execução (${status}).`)
}

/** Teto do limite de saída ao repetir uma resposta cortada. */
const MAX_RETRY_TOKENS = 32_000

const TRUNCATED_ISSUE =
  "A resposta foi cortada por passar do limite de tamanho. Responda só com o objeto JSON, sem raciocínio nem comentários, e com textos mais curtos (frases objetivas, sem repetir ideias)."

async function runLlmStep<S extends LlmStep>(def: PromptDefinition<S>, state: PipelineState, deps: PipelineDeps): Promise<StepOutput<S>> {
  const { system, user } = renderPrompt(def, state)
  const hash = promptHash(def as PromptDefinition<LlmStep>)
  const maxAttempts = 1 + (deps.maxRepairs ?? 2)
  let repair: { previousOutput: string; issues: string[] } | undefined
  let lastIssues: string[] = []
  let maxTokens = def.maxTokens

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let response: StructuredResponse
    try {
      response = await deps.provider.generate({
        system,
        user,
        schema: def.schema,
        effort: def.effort,
        maxTokens,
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
      // Sem texto nenhum: o modelo gastou todo o limite raciocinando.
      const why = response.text.trim() ? "Resposta interrompida (limite de tokens)." : "Resposta vazia: o limite de tokens acabou no raciocínio do modelo."
      await record({ raw: response.text.slice(0, 20_000) }, [why])
      if (attempt === maxAttempts) throw new GenerationError("llm_truncated", `Resposta truncada na etapa ${def.step}.`)
      // Mais espaço na próxima tentativa (o provedor ainda aplica o teto dele).
      maxTokens = Math.min(maxTokens * 2, MAX_RETRY_TOKENS)
      // Nova tentativa pedindo uma resposta mais curta (sem reenviar o texto cortado).
      repair = {
        previousOutput: "(resposta anterior cortada por ser longa demais)",
        issues: [TRUNCATED_ISSUE],
      }
      lastIssues = [TRUNCATED_ISSUE]
      continue
    }

    const json = parseJson(response.text)
    const fitted = json.ok ? fitToSchema(def.schema, json.value) : null
    const result: Validation<S> = fitted ? validateOutput(def, fitted.value, state) : { ok: false, issues: ["A resposta não é um JSON válido."] }
    if (result.ok) {
      await record(result.output, null)
      return result.output
    }
    lastIssues = result.issues
    // Última tentativa: se o formato está certo e só sobraram regras de estilo
    // da etapa, segue com a saída (a composição e a auditoria tratam o resto).
    if (attempt === maxAttempts && result.soft !== undefined) {
      await record(result.soft, result.issues.map((i) => `(aceito) ${i}`))
      return result.soft
    }
    await record(fitted ? fitted.value : { raw: response.text.slice(0, 20_000) }, result.issues)
    repair = { previousOutput: response.text.slice(0, 60_000), issues: result.issues }
  }
  const detail = lastIssues.slice(0, 3).join(" | ").slice(0, 300)
  throw new GenerationError(
    "llm_invalid_output",
    `A etapa ${def.step} não produziu saída válida após ${maxAttempts} tentativas.${detail ? ` Problemas: ${detail}` : ""}`,
  )
}

/**
 * Textos em partes: com mais de uma página, uma chamada por página. Cada
 * resposta fica pequena o bastante para o limite de saída dos modelos
 * gratuitos (escrever o site inteiro numa resposta só era a principal causa
 * de "resposta truncada"). As partes são unidas e validadas como um todo.
 */
async function runCopywriting(def: PromptDefinition<"copywriting">, state: PipelineState, deps: PipelineDeps): Promise<StepOutput<"copywriting">> {
  const structure = requireStructure(state)
  if (structure.pages.length <= 1) return runLlmStep(def, state, deps)
  const parts: StepOutput<"copywriting">[] = []
  for (const [i, page] of structure.pages.entries()) {
    const usedTitles = parts.map((p) => p.pages[0]?.seo.title).filter(Boolean)
    const others = structure.pages.filter((p) => p.path !== page.path).map((p) => p.path)
    const note = [
      `Parte ${String(i + 1)} de ${String(structure.pages.length)}: escreva SOMENTE a página ${page.path} (pages com exatamente 1 item, seções: ${page.sections.join(", ")}).`,
      `As outras páginas (${others.join(", ")}) são escritas em outras chamadas; mantenha o mesmo tom e não repita textos delas.`,
      ...(usedTitles.length > 0 ? [`Títulos de SEO já usados (não repita): ${usedTitles.join(" | ")}.`] : []),
      "headerCta e footerTagline valem para o site todo.",
    ].join("\n")
    const marker = "Escreva os textos de todas as páginas."
    const template = def.template.includes(marker) ? def.template.replace(marker, note) : `${def.template}\n\n${note}`
    const partDef: PromptDefinition<"copywriting"> = { ...def, template }
    const partState: PipelineState = { ...state, page_structure: { ...structure, pages: [page] } }
    parts.push(await runLlmStep(partDef, partState, deps))
  }
  const first = parts[0]
  if (!first) throw new GenerationError("internal", "Nenhuma parte dos textos foi gerada.")
  const merged = { pages: parts.flatMap((p) => p.pages.slice(0, 1)), headerCta: first.headerCta, footerTagline: first.footerTagline }
  const result = validateOutput(def, merged, state)
  if (result.ok) return result.output
  if (result.soft) return result.soft
  throw new GenerationError("llm_invalid_output", `Os textos das páginas não puderam ser unidos: ${result.issues.slice(0, 3).join(" | ").slice(0, 300)}`)
}

function requireStructure(state: PipelineState): StepOutput<"page_structure"> {
  if (!state.page_structure) throw new GenerationError("internal", "Estrutura das páginas ausente.")
  return state.page_structure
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
      // Saída aceita com ressalvas na última tentativa também é reaproveitada.
      const output = reused.ok ? reused.output : reused.soft
      if (output !== undefined) {
        Object.assign(state, { [step]: output })
        deps.onStep?.(step, "resume")
        continue
      }
    }
    deps.onStep?.(step, "start")
    if (!(await deps.budgetOk())) throw new GenerationError("budget_exceeded", "Orçamento mensal de IA atingido.")
    const output = step === "copywriting" ? await runCopywriting(def as PromptDefinition<"copywriting">, state, deps) : await runLlmStep(def, state, deps)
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
  const composed = composeDocument(state, deps.newId, media)
  const candidate = state.input.reference ? applyVisualReference(composed, state.input.reference) : composed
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
