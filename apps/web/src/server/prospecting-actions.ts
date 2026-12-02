"use server"

import { createPlacesClient, PlacesError, type PlaceCandidate, type PlacesErrorCode } from "@leadstudio/core/places"
import { computeOpportunityScore } from "@leadstudio/core/scoring"
import { normalizeWebsiteUrl } from "@leadstudio/core/contact"
import { dbErrorMessage, toDbErrorCode } from "@leadstudio/db"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction } from "@/lib/auth"
import { serverEnv } from "@/lib/env"
import { importSchema, prospectingSearchSchema } from "@/lib/lead-validation"
import { logger } from "@/lib/logger"
import { checkRateLimit } from "@/lib/rate-limit"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

const FORBIDDEN = failure("Você não tem permissão para esta ação.", { code: "forbidden" })

const PROVIDER_MESSAGES: Record<PlacesErrorCode, string> = {
  invalid_request: "A busca foi recusada pelo Google. Revise os termos e tente novamente.",
  unauthorized: "A chave do Google Places foi recusada. Verifique a configuração da plataforma.",
  rate_limited: "O Google limitou temporariamente as buscas. Tente novamente em instantes.",
  unavailable: "O Google Places não respondeu. Tente novamente em instantes.",
  invalid_response: "O Google Places retornou uma resposta inesperada.",
}

export interface ProspectResult extends PlaceCandidate {
  duplicateOf: string | null
}

export interface SearchOutcome {
  searchId: string
  places: ProspectResult[]
  nextPageToken: string | null
  quota: { used: number; limit: number }
}

const searchSchema = prospectingSearchSchema.extend({ orgId: uuidSchema })

export async function searchPlacesAction(input: unknown): Promise<ActionResult<SearchOutcome>> {
  const parsed = parseInput(searchSchema, input)
  if (!parsed.ok) return parsed.result
  const { orgId, keyword, region, center, radiusKm, minRating, pageToken } = parsed.data

  const ctx = await authorizeOrgAction(orgId, "prospecting.run")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("prospecting", ctx.user.id))) return RATE_LIMITED

  const env = serverEnv()
  if (!env.GOOGLE_PLACES_API_KEY) {
    return failure("A prospecção via Google Places não está configurada nesta instalação.", { code: "not_configured" })
  }

  const supabase = await createClient()
  const params = { keyword, region, center, radiusKm: center ? radiusKm : null, minRating, page: pageToken ? "next" : "first" }
  const begin = await supabase.rpc("begin_prospecting_search", {
    p_org: orgId,
    p_params: params,
    p_from_cache: false,
    p_cost_micros: env.PLACES_COST_MICROS_PER_REQUEST,
  })
  const reservation = begin.data?.[0]
  if (begin.error || !reservation) {
    return failure(dbErrorMessage(begin.error), { code: toDbErrorCode(begin.error) })
  }

  const client = createPlacesClient({ apiKey: env.GOOGLE_PLACES_API_KEY })
  try {
    const result = await client.searchText({
      textQuery: region ? `${keyword} em ${region}` : keyword,
      center: center ?? undefined,
      radiusMeters: center ? radiusKm * 1000 : undefined,
      minRating: minRating ?? undefined,
      pageToken: pageToken ?? undefined,
    })

    await supabase.rpc("complete_prospecting_search", {
      p_search: reservation.search_id,
      p_status: "completed",
      p_results: result.places.length,
    })

    const duplicates = new Map<string, string | null>()
    if (result.places.length > 0) {
      const { data } = await supabase.rpc("check_lead_duplicates", {
        p_org: orgId,
        p_items: result.places.map((p) => ({
          place_id: p.placeId,
          name: p.name,
          phone_e164: p.phoneE164,
          latitude: p.latitude,
          longitude: p.longitude,
        })),
      })
      for (const row of data ?? []) duplicates.set(row.place_id, row.lead_id)
    }

    if (result.discarded > 0) logger.warn({ discarded: result.discarded }, "places: itens descartados na validação")

    return success({
      searchId: reservation.search_id,
      places: result.places.map((p) => ({ ...p, duplicateOf: duplicates.get(p.placeId) ?? null })),
      nextPageToken: result.nextPageToken,
      quota: { used: reservation.used, limit: reservation.monthly_limit },
    })
  } catch (error) {
    const code: PlacesErrorCode = error instanceof PlacesError ? error.code : "unavailable"
    logger.error({ err: error, code }, "places: falha na busca")
    await supabase.rpc("complete_prospecting_search", {
      p_search: reservation.search_id,
      p_status: "failed",
      p_results: 0,
      p_error_code: code,
    })
    return failure(PROVIDER_MESSAGES[code], { code: `places_${code}` })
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
      rating: item.rating,
      ratingsCount: item.ratingsCount,
      businessStatus: item.businessStatus,
    })
    return {
      place_id: item.placeId,
      name: item.name,
      category: item.category,
      niche,
      website_url: websiteUrl,
      phone_e164: item.phoneE164,
      phone_display: item.phoneDisplay,
      address: item.address,
      city: item.city,
      state: item.state,
      latitude: item.latitude,
      longitude: item.longitude,
      rating: item.rating,
      ratings_count: item.ratingsCount,
      google_maps_url: item.googleMapsUrl?.startsWith("https://") ? item.googleMapsUrl : null,
      opportunity_score: score.score,
      score_breakdown: score.breakdown.map((f) => ({ ...f })),
      score_version: score.version,
      raw: { primaryType: item.primaryType, businessStatus: item.businessStatus },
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
