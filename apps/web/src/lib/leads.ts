import "server-only"

import type { StageKindEnum, TagColor } from "@leadstudio/db"
import { isOrgRole, type OrgRole } from "@leadstudio/security"
import { cache } from "react"
import { LEADS_PAGE_SIZE, normalizeSearch, type LeadListParams } from "./lead-validation"
import { createClient } from "./supabase/server"

export interface StageSummary {
  id: string
  /** Nulo nas etapas criadas pela equipe. */
  kind: StageKindEnum | null
  name: string
  position: number
  color: TagColor
}

export interface MemberSummary {
  userId: string
  role: OrgRole
  name: string
  email: string
}

export const getStages = cache(async (orgId: string): Promise<StageSummary[]> => {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("pipeline_stages")
    .select("id, kind, name, position, color")
    .eq("organization_id", orgId)
    .order("position")
  if (error) throw new Error("Falha ao carregar estágios")
  return data ?? []
})

export const getMembers = cache(async (orgId: string): Promise<MemberSummary[]> => {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("organization_members")
    .select("user_id, role, profile:profiles!organization_members_user_id_profiles_fkey(full_name, email)")
    .eq("organization_id", orgId)
  if (error) throw new Error("Falha ao carregar membros")
  return (data ?? [])
    .flatMap((m) =>
      isOrgRole(m.role)
        ? [{ userId: m.user_id, role: m.role, name: m.profile?.full_name || m.profile?.email || "Membro", email: m.profile?.email ?? "" }]
        : [],
    )
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"))
})

export const getTags = cache(async (orgId: string) => {
  const supabase = await createClient()
  const { data, error } = await supabase.from("tags").select("id, name, color").eq("organization_id", orgId).order("name")
  if (error) throw new Error("Falha ao carregar tags")
  return data ?? []
})

export interface LeadListItem {
  id: string
  name: string
  niche: string | null
  city: string | null
  state: string | null
  hasWebsite: boolean
  phone: string | null
  score: number
  ownerId: string | null
  stageId: string | null
  source: string
  createdAt: string
  tags: { id: string; name: string; color: TagColor }[]
}

export async function listLeads(
  orgId: string,
  userId: string,
  params: LeadListParams,
): Promise<{ items: LeadListItem[]; total: number }> {
  const supabase = await createClient()
  let query = supabase
    .from("leads")
    .select(
      "id, name, niche, city, state, has_website, phone_display, opportunity_score, owner_id, source, created_at, card:pipeline_cards!inner(stage_id), lead_tags(tag:tags(id, name, color))",
      { count: "exact" },
    )
    .eq("organization_id", orgId)
    .is("deleted_at", null)

  const q = params.q ? normalizeSearch(params.q) : ""
  // A normalização produz apenas [a-z0-9 ], portanto sem curingas do LIKE.
  if (q) query = query.like("normalized_name", `%${q}%`)
  if (params.stage) query = query.eq("card.stage_id", params.stage)
  if (params.owner === "me") query = query.eq("owner_id", userId)
  else if (params.owner === "none") query = query.is("owner_id", null)
  else if (params.owner) query = query.eq("owner_id", params.owner)
  if (params.website) query = query.eq("has_website", params.website === "with")
  if (params.minScore !== undefined) query = query.gte("opportunity_score", params.minScore)
  if (params.niche) query = params.niche === NO_FOLDER ? query.is("niche", null) : query.eq("niche", params.niche)
  if (params.city) query = params.city === NO_FOLDER ? query.is("city", null) : query.eq("city", params.city)

  if (params.sort === "score") query = query.order("opportunity_score", { ascending: false }).order("created_at", { ascending: false })
  else if (params.sort === "name") query = query.order("name")
  else query = query.order("created_at", { ascending: false })

  const from = (params.page - 1) * LEADS_PAGE_SIZE
  const { data, count, error } = await query.range(from, from + LEADS_PAGE_SIZE - 1)
  if (error) throw new Error("Falha ao carregar leads")

  return {
    total: count ?? 0,
    items: (data ?? []).map((l) => ({
      id: l.id,
      name: l.name,
      niche: l.niche,
      city: l.city,
      state: l.state,
      hasWebsite: l.has_website,
      phone: l.phone_display,
      score: l.opportunity_score,
      ownerId: l.owner_id,
      stageId: l.card?.stage_id ?? null,
      source: l.source,
      createdAt: l.created_at,
      tags: l.lead_tags.flatMap((t) => (t.tag ? [t.tag] : [])),
    })),
  }
}

/** Valor de filtro para leads sem nicho ou sem cidade. */
export const NO_FOLDER = "__none"

export interface LeadRegionFolder {
  /** Valor do filtro de cidade (nome da cidade ou NO_FOLDER). */
  city: string
  label: string
  state: string | null
  count: number
}

export interface LeadNicheFolder {
  /** Valor do filtro de nicho (nome do nicho ou NO_FOLDER). */
  niche: string
  label: string
  count: number
  regions: LeadRegionFolder[]
}

const FOLDER_BATCH = 1000
const FOLDER_MAX = 20_000

const folderKey = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase()

/**
 * Pastas de leads: nichos e, em cada um, as cidades já prospectadas. A mesma
 * cidade com e sem UF fica numa pasta só. Lê só nicho, cidade e UF (em lotes).
 */
export async function getLeadFolders(orgId: string): Promise<LeadNicheFolder[]> {
  const supabase = await createClient()
  const rows: { niche: string | null; city: string | null; state: string | null }[] = []
  for (let from = 0; from < FOLDER_MAX; from += FOLDER_BATCH) {
    const { data, error } = await supabase
      .from("leads")
      .select("niche, city, state")
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .order("id")
      .range(from, from + FOLDER_BATCH - 1)
    if (error) throw new Error("Falha ao carregar as pastas de leads")
    rows.push(...(data ?? []))
    if ((data?.length ?? 0) < FOLDER_BATCH) break
  }

  const niches = new Map<string, LeadNicheFolder & { byCity: Map<string, LeadRegionFolder> }>()
  for (const r of rows) {
    const niche = r.niche?.trim() || null
    const nk = niche ? folderKey(niche) : NO_FOLDER
    let folder = niches.get(nk)
    if (!folder) {
      folder = { niche: niche ?? NO_FOLDER, label: niche ?? "Sem nicho", count: 0, regions: [], byCity: new Map() }
      niches.set(nk, folder)
    }
    folder.count++
    const city = r.city?.trim() || null
    const ck = city ? folderKey(city) : NO_FOLDER
    let region = folder.byCity.get(ck)
    if (!region) {
      region = { city: city ?? NO_FOLDER, label: city ?? "Sem cidade", state: null, count: 0 }
      folder.byCity.set(ck, region)
    }
    region.count++
    if (!region.state && r.state) region.state = r.state
  }
  return [...niches.values()]
    .map(({ byCity, ...f }) => ({ ...f, regions: [...byCity.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "pt-BR")) }))
    .sort((a, b) => (a.niche === NO_FOLDER ? 1 : b.niche === NO_FOLDER ? -1 : b.count - a.count || a.label.localeCompare(b.label, "pt-BR")))
}

export const SOURCE_LABELS: Record<string, string> = {
  google_places: "Google Places",
  openstreetmap: "OpenStreetMap",
  instagram: "Instagram",
  manual: "Manual",
  import: "Importação",
  form: "Formulário",
}
