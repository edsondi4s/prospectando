import "server-only"

import { z } from "zod"
import { logger } from "./logger"

/**
 * Catálogo de modelos do OpenRouter (endpoint público, sem chave). Lido no
 * servidor e guardado em memória por 1 hora. Só entram modelos de texto que
 * aceitam resposta estruturada (`response_format`/`structured_outputs`), que o
 * gerador de sites exige.
 */

export const OPENROUTER_MODELS_URL = "https://openrouter.ai/api/v1/models"
const TTL_MS = 60 * 60 * 1000

export interface OpenRouterModel {
  id: string
  name: string
  free: boolean
  contextLength: number
  /** US$ por milhão de tokens de entrada e de saída. */
  inputPerMillion: number
  outputPerMillion: number
  created: number
  /** Adequado para gerar sites (família boa em JSON longo e português, contexto amplo). */
  forSites: boolean
}

export interface ModelCatalog {
  models: OpenRouterModel[]
  /** Recomendados para gerar sites, na ordem de preferência. */
  recommended: { model: OpenRouterModel; why: string }[]
  fetchedAt: number
}

const rawModel = z
  .object({
    id: z.string().max(120),
    name: z.string().max(200).optional(),
    created: z.number().optional(),
    context_length: z.number().nullish(),
    pricing: z.object({ prompt: z.string().optional(), completion: z.string().optional() }).loose().optional(),
    supported_parameters: z.array(z.string()).optional(),
    architecture: z.object({ output_modalities: z.array(z.string()).optional() }).loose().optional(),
  })
  .loose()

const ID = /^[a-z0-9][a-z0-9._-]{0,40}\/[a-z0-9][a-z0-9._:-]{0,80}$/i

/** Famílias que não são de texto, mesmo quando o catálogo não informa as saídas. */
const NOT_TEXT = /(^|[/-])(lyria|imagen|veo|whisper|tts|audio|music|image|embed(ding)?s?|guard|moderation)([-:.]|$)/i

const price = (v: string | undefined) => {
  const n = Number(v ?? "NaN")
  return Number.isFinite(n) && n >= 0 ? n * 1_000_000 : Number.POSITIVE_INFINITY
}

export function parseModels(json: unknown): OpenRouterModel[] {
  const data = z.object({ data: z.array(z.unknown()) }).safeParse(json)
  if (!data.success) return []
  const out: OpenRouterModel[] = []
  for (const item of data.data.data) {
    const m = rawModel.safeParse(item)
    if (!m.success || !ID.test(m.data.id)) continue
    const params = m.data.supported_parameters ?? []
    if (!params.includes("response_format") && !params.includes("structured_outputs")) continue
    // Só texto: modelos que também geram imagem, áudio ou música (ex.: Lyria)
    // anunciam "text" entre as saídas mas não devolvem o JSON do gerador.
    const outputs = m.data.architecture?.output_modalities
    if (outputs && (outputs.length === 0 || !outputs.every((o) => o === "text"))) continue
    if (NOT_TEXT.test(m.data.id)) continue
    const input = price(m.data.pricing?.prompt)
    const output = price(m.data.pricing?.completion)
    if (!Number.isFinite(input) || !Number.isFinite(output)) continue
    out.push({
      id: m.data.id,
      name: (m.data.name ?? m.data.id).slice(0, 120),
      free: input === 0 && output === 0,
      contextLength: m.data.context_length ?? 0,
      inputPerMillion: input,
      outputPerMillion: output,
      created: m.data.created ?? 0,
      forSites: false,
    })
  }
  for (const m of out) m.forSites = isSiteSuitable(m)
  return out.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
}

/**
 * Famílias adequadas para gerar sites: seguem o esquema JSON em respostas
 * longas e escrevem bem em português. Ficam de fora variantes de código,
 * visão, busca, raciocínio lento, versões de teste e modelos pequenos.
 */
const SITE_FAMILIES = [
  /^anthropic\/claude-/,
  /^google\/gemini-[\d.]+-(pro|flash)/,
  /^google\/gemini-(pro|flash)-latest/,
  /^openai\/gpt-(4o|4\.1|5)/,
  /^deepseek\/deepseek-(chat|v\d)/,
  /^qwen\/qwen(3|-2\.5-72b|-max|-plus)/,
  /^meta-llama\/llama-(3\.3-70b|4-(maverick|scout))/,
  /^mistralai\/mistral-(large|medium)/,
  /^x-ai\/grok-\d/,
  /^moonshotai\/kimi-k2/,
  /^z-ai\/glm-4\.[5-9]/,
]
const NOT_FOR_SITES = /preview|exp|beta|thinking|search|online|research|realtime|audio|vision|-vl|coder|codex|code-|math|distill|nano|tiny|instant|(^|[-/:])(\d|[12]\d)(\.\d+)?b($|[-:])/i
const MIN_SITE_CONTEXT = 64_000

export function isSiteSuitable(m: Pick<OpenRouterModel, "id" | "contextLength">): boolean {
  return m.contextLength >= MIN_SITE_CONTEXT && SITE_FAMILIES.some((f) => f.test(m.id)) && !NOT_FOR_SITES.test(m.id)
}

/**
 * Famílias recomendadas para gerar sites (JSON grande e bem formado, texto em
 * português). Para cada uma, entra o modelo mais novo que existir no catálogo.
 */
const RECOMMENDATIONS: { match: RegExp; exclude?: RegExp; free?: boolean; why: string }[] = [
  { match: /^anthropic\/claude-sonnet/, why: "Melhor qualidade de texto e design; pago (alguns centavos por site)." },
  { match: /^google\/gemini-[\d.]+-flash(?!-lite)/, why: "Rápido, barato e muito bom em JSON; ótimo custo-benefício." },
  { match: /^google\/gemini-[\d.]+-pro/, why: "Textos mais elaborados que o Flash; custo médio." },
  { match: /^openai\/gpt-[\d.]+-mini/, why: "Barato e confiável no formato; bom português." },
  { match: /^deepseek\/deepseek-(chat|v[\d.]+)/, exclude: /:free$/, why: "Muito barato, boa escrita." },
  { match: /:free$/, free: true, why: "Gratuito com a maior janela de contexto entre os adequados. Pode falhar ou demorar em horários de pico." },
]

export function recommend(models: OpenRouterModel[]): ModelCatalog["recommended"] {
  const out: ModelCatalog["recommended"] = []
  for (const rec of RECOMMENDATIONS) {
    const candidates = models.filter((m) => m.forSites && rec.match.test(m.id) && !rec.exclude?.test(m.id))
    const best = rec.free
      ? candidates.sort((a, b) => b.contextLength - a.contextLength || b.created - a.created)[0]
      : candidates.sort((a, b) => b.created - a.created)[0]
    if (best && !out.some((r) => r.model.id === best.id)) out.push({ model: best, why: rec.why })
  }
  return out
}

let cache: ModelCatalog | null = null

/** Catálogo (cache de 1 h). Falha de rede = null: a interface aceita o id digitado. */
export async function getModelCatalog(fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<ModelCatalog | null> {
  if (cache && now - cache.fetchedAt < TTL_MS) return cache
  try {
    const res = await fetchImpl(OPENROUTER_MODELS_URL, { signal: AbortSignal.timeout(8_000), headers: { Accept: "application/json" } })
    if (!res.ok) throw new Error(`OpenRouter respondeu ${String(res.status)}`)
    const models = parseModels(await res.json())
    if (models.length === 0) throw new Error("catálogo vazio")
    cache = { models, recommended: recommend(models), fetchedAt: now }
    return cache
  } catch (err) {
    logger.warn({ err }, "catálogo de modelos do OpenRouter indisponível")
    return cache
  }
}

export function resetModelCatalogCache(): void {
  cache = null
}
