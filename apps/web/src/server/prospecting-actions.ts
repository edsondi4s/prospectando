"use server"

import { createOsmClient, OsmError, type OsmCandidate, type OsmClient, type OsmErrorCode } from "@leadstudio/core/osm"
import { computeOpportunityScore } from "@leadstudio/core/scoring"
import { normalizeWebsiteUrl } from "@leadstudio/core/contact"
import { dbErrorMessage, toDbErrorCode } from "@leadstudio/db"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction } from "@/lib/auth"
import { readPublicEnv, serverEnv } from "@/lib/env"
import { importSchema, prospectingSearchSchema } from "@/lib/lead-validation"
import { logger } from "@/lib/logger"
import { checkRateLimit } from "@/lib/rate-limit"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

const FORBIDDEN = failure("Você não tem permissão para esta ação.", { code: "forbidden" })

const PROVIDER_MESSAGES: Record<OsmErrorCode, string> = {
  invalid_request: "A busca foi recusada. Use um termo com pelo menos 3 letras e tente novamente.",
  region_not_found: "Não encontramos essa região. Informe bairro e cidade (ex.: \"Pinheiros, São Paulo\") ou clique no mapa.",
  region_too_large: "Região muito ampla. Informe uma cidade ou bairro, ou clique no mapa e escolha um raio.",
  rate_limited: "O OpenStreetMap limitou temporariamente as buscas. Aguarde um minuto e tente novamente.",
  timeout: "A busca demorou demais. Diminua o raio ou escolha uma região menor.",
  unavailable: "O OpenStreetMap não respondeu. Tente novamente em instantes.",
  invalid_response: "O OpenStreetMap retornou uma resposta inesperada.",
}

/** Um cliente por processo: mantém o cache e o limite de 1 req/s do Nominatim. */
let osmClient: OsmClient | null = null
function getOsmClient(): OsmClient {
  if (!osmClient) {
    const env = serverEnv()
    const pub = readPublicEnv()
    const site = pub.ok ? pub.env.NEXT_PUBLIC_APP_URL : "http://localhost"
    osmClient = createOsmClient({
      userAgent: `LeadStudio/1.0 (+${site})`,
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
  quota: { used: number; limit: number }
}

const searchSchema = prospectingSearchSchema.extend({ orgId: uuidSchema })

export async function searchPlacesAction(input: unknown): Promise<ActionResult<SearchOutcome>> {
  const parsed = parseInput(searchSchema, input)
  if (!parsed.ok) return parsed.result
  const { orgId, keyword, region, center, radiusKm } = parsed.data

  const ctx = await authorizeOrgAction(orgId, "prospecting.run")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("prospecting", ctx.user.id))) return RATE_LIMITED
  if (!region.trim() && !center) return failure("Informe a região ou clique no mapa.", { code: "invalid_input" })

  const supabase = await createClient()
  const params = { keyword, region, center, radiusKm: center ? radiusKm : null, provider: "openstreetmap" }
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
