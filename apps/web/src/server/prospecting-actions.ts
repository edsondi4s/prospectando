"use server"

import { createLocalitiesClient, isUf, normalizeCep, type LocalitiesClient, type Locality } from "@leadstudio/core/localities"
import {
  createOsmClient,
  OsmError,
  type AdminBoundary,
  type OsmCandidate,
  type OsmClient,
  type OsmErrorCode,
  type ResultArea,
} from "@leadstudio/core/osm"
import { computeOpportunityScore } from "@leadstudio/core/scoring"
import { normalizeWebsiteUrl } from "@leadstudio/core/contact"
import { dbErrorMessage, toDbErrorCode } from "@leadstudio/db"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction } from "@/lib/auth"
import { readPublicEnv, serverEnv } from "@/lib/env"
import { importSchema, placeSchema, prospectingSearchSchema } from "@/lib/lead-validation"
import { logger } from "@/lib/logger"
import { checkRateLimit } from "@/lib/rate-limit"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

const FORBIDDEN = failure("Você não tem permissão para esta ação.", { code: "forbidden" })

const PROVIDER_MESSAGES: Record<OsmErrorCode, string> = {
  invalid_request: "A busca foi recusada. Use um termo com pelo menos 3 letras e tente novamente.",
  region_not_found: "Não encontramos essa região. Informe bairro e cidade (ex.: \"Pinheiros, São Paulo\") ou clique no mapa.",
  region_too_large: "Região muito ampla. Escolha uma cidade da lista, informe um bairro ou clique no mapa e escolha um raio.",
  niche_required: "Para buscar no estado inteiro, escolha um nicho da lista (ex.: padaria, dentista). Termos livres exigem uma cidade ou um raio no mapa.",
  rate_limited: "O OpenStreetMap limitou temporariamente as buscas. Aguarde um minuto e tente novamente.",
  timeout: "A consulta ficou pesada demais para o OpenStreetMap. Diminua o raio, escolha uma região menor ou use um nicho da lista.",
  busy: "Os servidores públicos do OpenStreetMap estão sobrecarregados agora. Aguarde alguns segundos e tente de novo (a busca não foi descontada da quota).",
  unavailable: "O OpenStreetMap não respondeu. Tente novamente em instantes.",
  invalid_response: "O OpenStreetMap retornou uma resposta inesperada.",
}

function userAgent(): string {
  const pub = readPublicEnv()
  return `LeadStudio/1.0 (+${pub.ok ? pub.env.NEXT_PUBLIC_APP_URL : "http://localhost"})`
}

/** Um cliente por processo: mantém o cache e o limite de 1 req/s do Nominatim. */
let osmClient: OsmClient | null = null
function getOsmClient(): OsmClient {
  if (!osmClient) {
    const env = serverEnv()
    osmClient = createOsmClient({
      userAgent: userAgent(),
      overpassUrl: env.OVERPASS_URL,
      nominatimUrl: env.NOMINATIM_URL,
    })
  }
  return osmClient
}

export interface ProspectResult extends OsmCandidate {
  duplicateOf: string | null
}

export interface SearchOutcome {
  searchId: string
  places: ProspectResult[]
  total: number
  regionLabel: string | null
  area: ResultArea | null
  quota: { used: number; limit: number }
}

const searchSchema = prospectingSearchSchema.extend({ orgId: uuidSchema })

export async function searchPlacesAction(input: unknown): Promise<ActionResult<SearchOutcome>> {
  const parsed = parseInput(searchSchema, input)
  if (!parsed.ok) return parsed.result
  const { orgId, keyword, region, center, radiusKm, place } = parsed.data

  const ctx = await authorizeOrgAction(orgId, "prospecting.run")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("prospecting", ctx.user.id))) return RATE_LIMITED
  if (!region.trim() && !center && !place) return failure("Informe a região ou clique no mapa.", { code: "invalid_input" })

  const supabase = await createClient()
  const params = { keyword, region, center, radiusKm: center ? radiusKm : null, place: center ? null : place, provider: "openstreetmap" }
  const begin = await supabase.rpc("begin_prospecting_search", {
    p_org: orgId,
    p_params: params,
    p_from_cache: false,
    p_cost_micros: 0,
  })
  const reservation = begin.data?.[0]
  if (begin.error || !reservation) {
    return failure(dbErrorMessage(begin.error), { code: toDbErrorCode(begin.error) })
  }

  try {
    const result = await getOsmClient().search({
      keyword,
      region: region || undefined,
      center: center ?? undefined,
      radiusMeters: center ? radiusKm * 1000 : undefined,
      admin: place ?? undefined,
    })

    await supabase.rpc("complete_prospecting_search", {
      p_search: reservation.search_id,
      p_status: "completed",
      p_results: result.places.length,
    })

    const duplicates = new Map<string, string | null>()
    // A verificação aceita até 60 itens por chamada.
    for (let i = 0; i < result.places.length; i += 60) {
      const chunk = result.places.slice(i, i + 60)
      const { data } = await supabase.rpc("check_lead_duplicates", {
        p_org: orgId,
        p_items: chunk.map((p) => ({
          place_id: p.placeId,
          name: p.name,
          phone_e164: p.phoneE164,
          latitude: p.latitude,
          longitude: p.longitude,
        })),
      })
      for (const row of data ?? []) duplicates.set(row.place_id, row.lead_id)
    }

    if (result.discarded > 0) logger.info({ discarded: result.discarded }, "osm: itens sem nome ou inválidos descartados")

    return success({
      searchId: reservation.search_id,
      places: result.places.map((p) => ({ ...p, duplicateOf: duplicates.get(p.placeId) ?? null })),
      total: result.total,
      regionLabel: result.regionLabel,
      area: result.area,
      quota: { used: reservation.used, limit: reservation.monthly_limit },
    })
  } catch (error) {
    const code: OsmErrorCode = error instanceof OsmError ? error.code : "unavailable"
    logger.error({ err: error, code }, "osm: falha na busca")
    await supabase.rpc("complete_prospecting_search", {
      p_search: reservation.search_id,
      p_status: "failed",
      p_results: 0,
      p_error_code: code,
    })
    return failure(PROVIDER_MESSAGES[code], { code: `osm_${code}` })
  }
}

/** IBGE (cidades e estados) e ViaCEP (CEP): sem chave, um cliente por processo. */
let localitiesClient: LocalitiesClient | null = null
function getLocalitiesClient(): LocalitiesClient {
  localitiesClient ??= createLocalitiesClient({ userAgent: userAgent() })
  return localitiesClient
}

const localitySearchSchema = z.object({ orgId: uuidSchema, query: z.string().trim().min(2).max(80) })

/** Autocomplete da região: a lista de municípios fica em memória no servidor. */
export async function searchLocalitiesAction(input: unknown): Promise<ActionResult<Locality[]>> {
  const parsed = parseInput(localitySearchSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "prospecting.run")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("autocomplete", ctx.user.id))) return RATE_LIMITED
  return success(await getLocalitiesClient().search(parsed.data.query, 8))
}

const resolvePlaceSchema = z.object({ orgId: uuidSchema, place: placeSchema })

/** Cidade/estado escolhido → localização e contorno para o mapa (Nominatim, 1 consulta por escolha, com cache). */
export async function resolvePlaceAction(input: unknown): Promise<ActionResult<AdminBoundary | null>> {
  const parsed = parseInput(resolvePlaceSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "prospecting.run")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("autocomplete", ctx.user.id))) return RATE_LIMITED
  try {
    return success(await getOsmClient().resolveAdmin(parsed.data.place))
  } catch (error) {
    // O mapa é só referência visual: a busca usa o limite oficial mesmo sem ele.
    logger.warn({ err: error }, "nominatim: não foi possível localizar a região escolhida")
    return success(null)
  }
}

export interface CepOutcome {
  cep: string
  /** Texto para o campo de região, ex.: "Pinheiros, São Paulo - SP". */
  label: string
  /** Centro aproximado do bairro (Nominatim), quando encontrado. */
  center: { latitude: number; longitude: number } | null
  /** Município do CEP, usado quando o bairro não é localizado. */
  city: { kind: "city"; ibge: number; name: string; uf: string } | null
}

const cepSchema = z.object({ orgId: uuidSchema, cep: z.string().trim().max(12) })

/** CEP → endereço (ViaCEP) → centro do bairro (Nominatim, com cache e 1 req/s). */
export async function lookupCepAction(input: unknown): Promise<ActionResult<CepOutcome>> {
  const parsed = parseInput(cepSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "prospecting.run")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("autocomplete", ctx.user.id))) return RATE_LIMITED
  if (!normalizeCep(parsed.data.cep)) return failure("CEP inválido. Use 8 dígitos, ex.: 01310-100.", { code: "invalid_input" })

  let info
  try {
    info = await getLocalitiesClient().lookupCep(parsed.data.cep)
  } catch (error) {
    logger.warn({ err: error }, "viacep: falha na consulta")
    return failure("Não foi possível consultar o CEP agora. Tente novamente ou digite a cidade.", { code: "cep_unavailable" })
  }
  if (!info) return failure("CEP não encontrado.", { code: "cep_not_found" })

  const cityLabel = `${info.city} - ${info.uf}`
  let center: CepOutcome["center"] = null
  if (info.district) {
    try {
      const found = await getOsmClient().geocode(`${info.district}, ${info.city}, ${info.uf}`)
      if (found) center = { latitude: found.latitude, longitude: found.longitude }
    } catch (error) {
      logger.warn({ err: error }, "nominatim: bairro do CEP não localizado")
    }
  }
  return success({
    cep: info.cep,
    label: info.district ? `${info.district}, ${cityLabel}` : cityLabel,
    center,
    city: info.ibge && isUf(info.uf) ? { kind: "city", ibge: info.ibge, name: info.city, uf: info.uf } : null,
  })
}

export interface ImportOutcome {
  created: number
  duplicates: number
  leadIds: Record<string, string>
}

export async function importLeadsAction(input: unknown): Promise<ActionResult<ImportOutcome>> {
  const parsed = parseInput(importSchema, input)
  if (!parsed.ok) return parsed.result
  const { orgId, searchId, niche, items } = parsed.data

  const ctx = await authorizeOrgAction(orgId, "prospecting.run")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED

  // O cliente não é fonte confiável do score nem das URLs: recalculados aqui.
  const payload = items.map((item) => {
    const websiteUrl = normalizeWebsiteUrl(item.websiteUrl)
    const score = computeOpportunityScore({
      websiteUrl,
      hasPhone: item.phoneE164 !== null,
      hasEmail: item.email !== null,
      hasAddress: item.address !== null,
    })
    return {
      place_id: item.placeId,
      name: item.name,
      category: item.category,
      niche,
      website_url: websiteUrl,
      phone_e164: item.phoneE164,
      phone_display: item.phoneDisplay,
      email: item.email,
      address: item.address,
      city: item.city,
      state: item.state,
      latitude: item.latitude,
      longitude: item.longitude,
      opportunity_score: score.score,
      score_breakdown: score.breakdown.map((f) => ({ ...f })),
      score_version: score.version,
      raw: { primaryType: item.primaryType, openingHours: item.openingHours },
    }
  })

  const supabase = await createClient()
  const { data, error } = await supabase.rpc("import_places_leads", { p_org: orgId, p_search: searchId, p_items: payload })
  if (error || !data) return failure(dbErrorMessage(error))

  const leadIds: Record<string, string> = {}
  let created = 0
  for (const row of data) {
    leadIds[row.place_id] = row.lead_id
    if (row.status === "created") created += 1
  }
  revalidatePath(`/o/${ctx.org.slug}`, "layout")
  const duplicates = data.length - created
  return success(
    { created, duplicates, leadIds },
    created > 0
      ? `${created} lead${created > 1 ? "s" : ""} importado${created > 1 ? "s" : ""}${duplicates ? ` · ${duplicates} já existia${duplicates > 1 ? "m" : ""}` : ""}.`
      : "Todos os selecionados já existiam como leads.",
  )
}

const quotaSchema = z.object({ orgId: uuidSchema })

export async function prospectingQuotaAction(input: unknown): Promise<ActionResult<{ used: number; limit: number; resetsAt: string }>> {
  const parsed = parseInput(quotaSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "leads.read")
  if (!ctx) return FORBIDDEN
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("prospecting_quota", { p_org: parsed.data.orgId })
  const row = data?.[0]
  if (error || !row) return failure(dbErrorMessage(error))
  return success({ used: row.used, limit: row.monthly_limit, resetsAt: row.resets_at })
}
