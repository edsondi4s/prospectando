import { z } from "zod"

/** Filtros da listagem de protótipos, lidos da URL (valores inválidos são ignorados). */
export const prototypeListParamsSchema = z.object({
  q: z.string().trim().max(100).optional().catch(undefined),
  niche: z.string().trim().max(120).optional().catch(undefined),
  city: z.string().trim().max(160).optional().catch(undefined),
  origin: z.enum(["ai", "template"]).optional().catch(undefined),
  status: z.enum(["draft", "published", "archived"]).optional().catch(undefined),
  /** Com assinatura ativa (inclui em teste e com pagamento atrasado) ou sem assinatura. */
  subscription: z.enum(["active", "none"]).optional().catch(undefined),
  sort: z.enum(["recent", "oldest", "name"]).default("recent").catch("recent"),
  page: z.coerce.number().int().min(1).max(10_000).default(1).catch(1),
  view: z.enum(["list", "grid"]).default("list").catch("list"),
})
export type PrototypeListParams = z.output<typeof prototypeListParamsSchema>

export const PROTOTYPES_PAGE_SIZE = 50

export interface PrototypeRow {
  id: string
  name: string
  status: string
  created_at: string
  /** Só na listagem de sites publicados. */
  published_at?: string | null
  site_slug?: string | null
  lead_id: string | null
  lead: { name: string; niche: string | null; category: string | null; city: string | null; state: string | null } | null
  pages: { count: number }[]
}

/** Assinaturas que mantêm o cliente ativo. */
export const LIVE_SUBSCRIPTION_STATUSES = ["active", "trialing", "past_due"] as const
export type LiveSubscriptionStatus = (typeof LIVE_SUBSCRIPTION_STATUSES)[number]

export interface PrototypeListItem extends PrototypeRow {
  niche: string | null
  place: string | null
  origin: "ai" | "template"
  /** Assinatura viva do protótipo (null = sem assinatura ou sem permissão para ver). */
  subscription?: LiveSubscriptionStatus | null
}

/** Busca sem diferenciar maiúsculas e acentos. */
export function normalize(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim()
}

const nicheOf = (row: PrototypeRow) => row.lead?.niche?.trim() || row.lead?.category?.trim() || null
const placeOf = (row: PrototypeRow) => {
  const city = row.lead?.city?.trim()
  if (!city) return null
  const uf = row.lead?.state?.trim()
  return uf ? `${city} - ${uf}` : city
}

/** Junta nicho, cidade e origem (gerado com IA ou modelo pronto) a cada protótipo. */
export function enrichPrototypes(rows: PrototypeRow[], generatedByAi: ReadonlySet<string>): PrototypeListItem[] {
  return rows.map((row) => ({ ...row, niche: nicheOf(row), place: placeOf(row), origin: generatedByAi.has(row.id) ? "ai" : "template" }))
}

const collator = new Intl.Collator("pt-BR", { sensitivity: "base" })

/** Opções dos filtros a partir do que existe na organização, com contagem. */
export function filterOptions(items: PrototypeListItem[]): { niches: { value: string; count: number }[]; places: { value: string; count: number }[] } {
  const count = (values: (string | null)[]) => {
    const map = new Map<string, number>()
    for (const v of values) if (v) map.set(v, (map.get(v) ?? 0) + 1)
    return [...map].map(([value, n]) => ({ value, count: n })).sort((a, b) => collator.compare(a.value, b.value))
  }
  return { niches: count(items.map((i) => i.niche)), places: count(items.map((i) => i.place)) }
}

/** Aplica busca, filtros e ordenação; devolve a página pedida e o total filtrado. */
export function applyPrototypeFilters(
  items: PrototypeListItem[],
  params: PrototypeListParams,
): { items: PrototypeListItem[]; total: number; page: number; pages: number } {
  const q = params.q ? normalize(params.q) : ""
  const filtered = items.filter((item) => {
    if (q) {
      const haystack = normalize([item.name, item.lead?.name, item.niche, item.place].filter(Boolean).join(" "))
      if (!q.split(/\s+/).every((term) => haystack.includes(term))) return false
    }
    if (params.niche && item.niche !== params.niche) return false
    if (params.city && item.place !== params.city) return false
    if (params.origin && item.origin !== params.origin) return false
    if (params.status && item.status !== params.status) return false
    if (params.subscription === "active" && !item.subscription) return false
    if (params.subscription === "none" && item.subscription) return false
    return true
  })
  const sorted = [...filtered].sort((a, b) => {
    if (params.sort === "name") return collator.compare(a.lead?.name ?? a.name, b.lead?.name ?? b.name)
    const diff = new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
    return params.sort === "oldest" ? diff : -diff
  })
  const pages = Math.max(1, Math.ceil(sorted.length / PROTOTYPES_PAGE_SIZE))
  const page = Math.min(params.page, pages)
  return { items: sorted.slice((page - 1) * PROTOTYPES_PAGE_SIZE, page * PROTOTYPES_PAGE_SIZE), total: sorted.length, page, pages }
}

export function hasPrototypeFilters(params: PrototypeListParams): boolean {
  return Boolean(params.q || params.niche || params.city || params.origin || params.status || params.subscription)
}

export interface LibraryRow {
  published_version_id: string | null
  lead: { niche: string | null; category: string | null } | null
}

/** Totais e nichos de protótipos em andamento e de sites publicados (menu lateral). */
export function libraryCounts(rows: LibraryRow[]): Record<"drafts" | "published", { count: number; niches: { value: string; count: number }[] }> {
  const group = (list: LibraryRow[]) => {
    const map = new Map<string, number>()
    for (const row of list) {
      const niche = row.lead?.niche?.trim() || row.lead?.category?.trim()
      if (niche) map.set(niche, (map.get(niche) ?? 0) + 1)
    }
    return { count: list.length, niches: [...map].map(([value, count]) => ({ value, count })).sort((a, b) => collator.compare(a.value, b.value)) }
  }
  return { drafts: group(rows.filter((r) => r.published_version_id === null)), published: group(rows.filter((r) => r.published_version_id !== null)) }
}
