import { z } from "zod"

/** Formato devolvido por public.site_insights (ver migration de métricas). */
const count = z.coerce.number().int().nonnegative().catch(0)
const totalsSchema = z
  .object({
    visitors: count,
    pageviews: count,
    conversions: count,
    converters: count,
    sessions: count,
    bounces: count,
    avgEngagedSeconds: z.coerce.number().nonnegative().catch(0),
    avgScroll: z.coerce.number().nonnegative().catch(0),
  })
  .catch({ visitors: 0, pageviews: 0, conversions: 0, converters: 0, sessions: 0, bounces: 0, avgEngagedSeconds: 0, avgScroll: 0 })
export type InsightTotals = z.infer<typeof totalsSchema>

const list = <T extends z.ZodType>(item: T) => z.array(item).catch([])

export const insightsSchema = z.object({
  days: count,
  live: count,
  totals: z.object({ current: totalsSchema.optional(), previous: totalsSchema.optional() }).nullable().catch(null),
  daily: list(z.object({ day: z.string(), visitors: count, pageviews: count, conversions: count })),
  sources: list(z.object({ source: z.string(), visitors: count, paid: z.boolean().nullable().catch(null) })),
  campaigns: list(z.object({ campaign: z.string(), source: z.string().nullable(), visitors: count })),
  pages: list(z.object({ path: z.string(), pageviews: count, visitors: count })),
  devices: list(z.object({ device: z.string(), visitors: count })),
  browsers: list(z.object({ name: z.string(), visitors: count })),
  systems: list(z.object({ name: z.string(), visitors: count })),
  cities: list(z.object({ city: z.string(), region: z.string().nullable(), country: z.string().nullable(), visitors: count })),
  conversions: list(z.object({ kind: z.string(), count, visitors: count })),
  hours: list(z.object({ hour: count, pageviews: count })),
  weekdays: list(z.object({ weekday: count, pageviews: count })),
  clickTargets: list(z.object({ target: z.string(), clicks: count })),
  newVisitors: count,
})
export type SiteInsights = z.infer<typeof insightsSchema>

const EMPTY_TOTALS: InsightTotals = { visitors: 0, pageviews: 0, conversions: 0, converters: 0, sessions: 0, bounces: 0, avgEngagedSeconds: 0, avgScroll: 0 }

export function parseInsights(raw: unknown): SiteInsights | null {
  const parsed = insightsSchema.safeParse(raw)
  if (!parsed.success) return null
  // Dia como AAAA-MM-DD (o banco devolve timestamp sem fuso).
  return { ...parsed.data, daily: parsed.data.daily.map((d) => ({ ...d, day: d.day.slice(0, 10) })) }
}

export const currentTotals = (i: SiteInsights): InsightTotals => i.totals?.current ?? EMPTY_TOTALS
export const previousTotals = (i: SiteInsights): InsightTotals => i.totals?.previous ?? EMPTY_TOTALS

const SOURCE_LABELS: Record<string, string> = {
  direct: "Direto (digitou o endereço ou link salvo)",
  google: "Google",
  instagram: "Instagram",
  facebook: "Facebook",
  whatsapp: "WhatsApp",
  tiktok: "TikTok",
  youtube: "YouTube",
  bing: "Bing",
  linkedin: "LinkedIn",
  x: "X (Twitter)",
  other_search: "Outros buscadores",
  email: "E-mail",
}
export const sourceLabel = (source: string) => SOURCE_LABELS[source] ?? source

const DEVICE_LABELS: Record<string, string> = { mobile: "Celular", tablet: "Tablet", desktop: "Computador" }
export const deviceLabel = (device: string) => DEVICE_LABELS[device] ?? device

const CONVERSION_LABELS: Record<string, string> = {
  whatsapp: "Cliques no WhatsApp",
  phone: "Cliques para ligar",
  email: "Cliques no e-mail",
  form: "Formulários enviados",
  cta: "Cliques em botões de contato",
  map: "Cliques em “como chegar”",
}
export const conversionLabel = (kind: string) => CONVERSION_LABELS[kind] ?? kind

export const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"]
const ON_WEEKDAY = ["aos domingos", "às segundas", "às terças", "às quartas", "às quintas", "às sextas", "aos sábados"]

/** Variação percentual contra o período anterior (null quando não há base). */
export function delta(current: number, previous: number): number | null {
  if (previous <= 0) return null
  return Math.round(((current - previous) / previous) * 100)
}

export function share(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0
}

export function formatDuration(seconds: number): string {
  const s = Math.round(seconds)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  const rest = s % 60
  return rest ? `${m}min ${rest}s` : `${m}min`
}

/**
 * Leitura em linguagem simples para o dono do negócio: de onde vêm os
 * clientes, por onde acessam, quando e quantos entraram em contato.
 */
export function buildHighlights(i: SiteInsights): string[] {
  const t = currentTotals(i)
  const p = previousTotals(i)
  if (t.visitors === 0) return []
  const out: string[] = []
  const change = delta(t.visitors, p.visitors)
  out.push(
    `${t.visitors.toLocaleString("pt-BR")} ${t.visitors === 1 ? "pessoa visitou" : "pessoas visitaram"} o site nos últimos ${i.days} dias` +
      (change === null ? "." : change === 0 ? ", o mesmo que no período anterior." : `, ${Math.abs(change)}% ${change > 0 ? "a mais" : "a menos"} que no período anterior.`),
  )
  if (t.conversions > 0) {
    const rate = share(t.converters, t.visitors)
    out.push(`${t.conversions.toLocaleString("pt-BR")} ${t.conversions === 1 ? "contato" : "contatos"} gerados pelo site (${rate}% dos visitantes entraram em contato).`)
    const top = [...i.conversions].sort((a, b) => b.count - a.count)[0]
    if (top && i.conversions.length > 1) out.push(`O canal de contato mais usado foi: ${conversionLabel(top.kind).toLowerCase()}.`)
  }
  const source = i.sources[0]
  const sourceTotal = i.sources.reduce((s, x) => s + x.visitors, 0)
  if (source && sourceTotal > 0) out.push(`A maior parte dos visitantes chegou por ${sourceLabel(source.source).split(" (")[0]} (${share(source.visitors, sourceTotal)}%).`)
  const deviceTotal = i.devices.reduce((s, d) => s + d.visitors, 0)
  const mobile = i.devices.find((d) => d.device === "mobile")?.visitors ?? 0
  if (deviceTotal > 0) out.push(`${share(mobile, deviceTotal)}% das visitas foram pelo celular.`)
  const peakHour = [...i.hours].sort((a, b) => b.pageviews - a.pageviews)[0]
  const peakDay = [...i.weekdays].sort((a, b) => b.pageviews - a.pageviews)[0]
  if (peakHour && peakHour.pageviews > 0 && peakDay && peakDay.pageviews > 0) {
    out.push(`O site é mais visitado ${ON_WEEKDAY[peakDay.weekday] ?? ""}, por volta das ${peakHour.hour}h.`)
  }
  const city = i.cities[0]
  if (city) out.push(`Cidade com mais visitantes: ${city.city}${city.region ? ` (${city.region})` : ""}.`)
  if (t.avgEngagedSeconds > 0) out.push(`Cada visita dura em média ${formatDuration(t.avgEngagedSeconds)} com o site aberto.`)
  return out
}
