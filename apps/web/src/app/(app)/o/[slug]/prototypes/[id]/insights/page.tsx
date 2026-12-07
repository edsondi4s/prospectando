import { can } from "@leadstudio/security"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { cn } from "@leadstudio/ui/cn"
import { ArrowDownRight, ArrowLeft, ArrowUpRight, ExternalLink, Lightbulb } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { z } from "zod"
import { BarList, DailyColumns } from "@/components/dashboard/charts"
import { Heatmap, type HeatmapDevice } from "@/components/sites/heatmap"
import { LiveRefresh, PrintButton } from "@/components/sites/insights-client"
import { VisitorGlobe } from "@/components/sites/visitor-globe"
import { parsePlaces } from "@/lib/geo-places"
import { requireOrg } from "@/lib/auth"
import { snapshotDocument } from "@/lib/public-site"
import { publicSiteUrl } from "@/lib/site-host"
import {
  buildHighlights,
  conversionLabel,
  currentTotals,
  delta,
  deviceLabel,
  formatDuration,
  parseInsights,
  previousTotals,
  share,
  sourceLabel,
  WEEKDAYS,
} from "@/lib/site-insights"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

export const metadata: Metadata = { title: "Métricas do site" }

const RANGES = [7, 30, 90] as const
const DEVICES: HeatmapDevice[] = ["mobile", "desktop", "tablet"]
/** Fuso dos relatórios (dias e horários de pico). */
const TZ = "America/Sao_Paulo"

const heatmapSchema = z.object({
  total: z.coerce.number().catch(0),
  pageHeight: z.coerce.number().nullable().catch(null),
  points: z.array(z.tuple([z.coerce.number(), z.coerce.number()])).catch([]),
  scrollReach: z.array(z.object({ depth: z.coerce.number(), share: z.coerce.number().nullable().catch(0) })).catch([]),
  sessions: z.coerce.number().catch(0),
})

function Stat({ label, value, previous, current, hint, invert }: { label: string; value: string; current: number; previous: number; hint?: string; invert?: boolean }) {
  const change = delta(current, previous)
  const good = change !== null && (invert ? change < 0 : change > 0)
  return (
    <Card>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-3xl font-semibold tabular-nums">{value}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-1.5 pt-1 text-xs text-muted-foreground">
        {change !== null && change !== 0 ? (
          <span className={cn("inline-flex items-center gap-0.5 font-medium", good ? "text-success-text" : "text-danger-text")}>
            {change > 0 ? <ArrowUpRight aria-hidden className="size-3.5" /> : <ArrowDownRight aria-hidden className="size-3.5" />}
            {change > 0 ? "+" : ""}
            {change}%<span className="sr-only"> em relação ao período anterior</span>
          </span>
        ) : null}
        <span>{hint ?? (change === null ? "sem período anterior" : "vs. período anterior")}</span>
      </CardContent>
    </Card>
  )
}

function Section({ title, description, children, className }: { title: string; description?: string; children: React.ReactNode; className?: string }) {
  return (
    <Card className={cn("break-inside-avoid", className)}>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="pt-4">{children}</CardContent>
    </Card>
  )
}

function href(base: string, params: Record<string, string | number | undefined>) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") q.set(k, String(v))
  const s = q.toString()
  return s ? `${base}?${s}` : base
}

export default async function SiteInsightsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; id: string }>
  searchParams: Promise<{ days?: string; page?: string; device?: string }>
}) {
  const { slug, id } = await params
  const sp = await searchParams
  const ctx = await requireOrg(slug, "leads.read")
  if (!uuidSchema.safeParse(id).success) notFound()
  const supabase = await createClient()
  const base = `/o/${ctx.org.slug}/prototypes/${id}`
  const days = RANGES.find((r) => String(r) === sp.days) ?? 30
  const device: HeatmapDevice = DEVICES.find((d) => d === sp.device) ?? "mobile"

  const { data: proto } = await supabase
    .from("prototypes")
    .select("id, name, site_slug, published_version_id, published_at, lead:leads(name)")
    .eq("organization_id", ctx.org.id)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  if (!proto) notFound()

  const [insightsRes, versionRes, domainsRes, placesRes] = await Promise.all([
    supabase.rpc("site_insights", { p_prototype: id, p_days: days, p_tz: TZ }),
    proto.published_version_id
      ? supabase.from("prototype_versions").select("snapshot").eq("prototype_id", id).eq("id", proto.published_version_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("prototype_domains").select("hostname, verified_at").eq("prototype_id", id).eq("status", "active").order("verified_at").limit(1),
    supabase.rpc("site_places", { p_prototype: id, p_days: days }),
  ])
  const places = placesRes.error ? [] : parsePlaces(placesRes.data)
  const insights = insightsRes.error ? null : parseInsights(insightsRes.data)
  const doc = versionRes.data ? snapshotDocument(versionRes.data.snapshot, id) : null
  const pages = doc?.pages ?? []
  const path = pages.find((p) => p.path === sp.page)?.path ?? pages[0]?.path ?? "/"
  const heatPage = pages.find((p) => p.path === path)
  const heatRes = doc ? await supabase.rpc("site_heatmap", { p_prototype: id, p_path: path, p_device: device, p_days: days }) : null
  const heat = heatRes && !heatRes.error ? heatmapSchema.safeParse(heatRes.data) : null
  const heatData = heat?.success ? heat.data : null

  const published = proto.published_version_id !== null
  const siteUrl = published ? publicSiteUrl({ slug: proto.site_slug, primaryHost: domainsRes.data?.[0]?.hostname ?? null }) : null
  const clientName = proto.lead?.name ?? proto.name
  const t = insights ? currentTotals(insights) : null
  const p = insights ? previousTotals(insights) : null
  const highlights = insights ? buildHighlights(insights) : []
  const period = (extra: Record<string, string | number | undefined> = {}) =>
    href(`${base}/insights`, { days: days === 30 ? undefined : days, page: path === "/" ? undefined : path, device: device === "mobile" ? undefined : device, ...extra })

  const sourceTotal = insights?.sources.reduce((s, x) => s + x.visitors, 0) ?? 0
  const deviceTotal = insights?.devices.reduce((s, x) => s + x.visitors, 0) ?? 0
  const pagesTotal = insights?.pages.reduce((s, x) => s + x.pageviews, 0) ?? 0
  const hoursByCount = insights ? [...insights.hours].sort((a, b) => b.pageviews - a.pageviews).slice(0, 6) : []
  const weekdays = insights ? WEEKDAYS.map((name, i) => ({ key: String(i), name, value: insights.weekdays.find((w) => w.weekday === i)?.pageviews ?? 0 })) : []
  const returning = t ? Math.max(0, t.visitors - (insights?.newVisitors ?? 0)) : 0
  const generatedAt = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeStyle: "short", timeZone: TZ }).format(new Date())

  return (
    <div className="grid gap-6 print:gap-4">
      <LiveRefresh />
      <div className="grid gap-3">
        <Link href={base} className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground print:hidden">
          <ArrowLeft aria-hidden className="size-4" /> Voltar ao protótipo
        </Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="grid gap-1">
            <h1 className="text-2xl font-semibold tracking-tight">Métricas do site · {clientName}</h1>
            <p className="text-sm text-muted-foreground">
              {siteUrl ? siteUrl.replace(/^https?:\/\//, "") : "Site fora do ar"} · últimos {days} dias
              <span className="hidden print:inline"> · relatório gerado em {generatedAt}</span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <nav aria-label="Período" className="inline-flex rounded-lg border border-border bg-surface p-0.5">
              {RANGES.map((r) => (
                <Link
                  key={r}
                  href={period({ days: r === 30 ? undefined : r })}
                  aria-current={r === days ? "page" : undefined}
                  className={cn(
                    "rounded-md px-3 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground",
                    r === days && "bg-surface-3 font-medium text-foreground",
                  )}
                >
                  {r} dias
                </Link>
              ))}
            </nav>
            {siteUrl ? (
              <Button size="sm" variant="secondary" asChild>
                <a href={siteUrl} target="_blank" rel="noopener noreferrer">
                  <ExternalLink aria-hidden /> Abrir site
                </a>
              </Button>
            ) : null}
            <PrintButton />
          </div>
        </div>
      </div>

      {!published ? (
        <Card>
          <CardContent className="py-6 text-sm">
            Este site ainda não foi publicado. {can(ctx.role, "prototypes.publish") ? "Publique na página do protótipo para começar a medir visitas." : "Peça para alguém da equipe publicar."}
          </CardContent>
        </Card>
      ) : null}

      {!insights || !t || !p ? (
        <Card>
          <CardContent className="py-6 text-sm text-muted-foreground">Não foi possível carregar as métricas agora. Tente novamente em instantes.</CardContent>
        </Card>
      ) : (
        <>
          <div className="flex items-center gap-2 text-sm" aria-live="polite">
            <span className="relative flex size-2.5" aria-hidden>
              {insights.live > 0 ? <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60 motion-reduce:animate-none" /> : null}
              <span className={cn("relative inline-flex size-2.5 rounded-full", insights.live > 0 ? "bg-success" : "bg-muted-foreground/40")} />
            </span>
            <span>
              <strong className="tabular-nums">{insights.live}</strong> {insights.live === 1 ? "pessoa no site agora" : "pessoas no site agora"}
            </span>
            <span className="text-xs text-muted-foreground">(últimos 5 minutos · atualiza sozinho)</span>
          </div>

          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 print:grid-cols-3">
            <Stat label="Visitantes" value={t.visitors.toLocaleString("pt-BR")} current={t.visitors} previous={p.visitors} />
            <Stat label="Páginas vistas" value={t.pageviews.toLocaleString("pt-BR")} current={t.pageviews} previous={p.pageviews} />
            <Stat label="Contatos gerados" value={t.conversions.toLocaleString("pt-BR")} current={t.conversions} previous={p.conversions} />
            <Stat
              label="Taxa de contato"
              value={`${share(t.converters, t.visitors)}%`}
              current={share(t.converters, t.visitors)}
              previous={share(p.converters, p.visitors)}
              hint="visitantes que entraram em contato"
            />
            <Stat label="Tempo médio" value={formatDuration(t.avgEngagedSeconds)} current={t.avgEngagedSeconds} previous={p.avgEngagedSeconds} hint="com o site aberto na tela" />
            <Stat
              label="Saíram sem interagir"
              value={`${share(t.bounces, t.sessions)}%`}
              current={share(t.bounces, t.sessions)}
              previous={share(p.bounces, p.sessions)}
              invert
              hint="viram 1 página e não clicaram"
            />
          </div>

          {highlights.length > 0 ? (
            <Section title="Resumo para o cliente" description="Leitura em linguagem simples para apresentar o resultado do site.">
              <ul className="grid gap-2 text-sm">
                {highlights.map((h) => (
                  <li key={h} className="flex gap-2">
                    <Lightbulb aria-hidden className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </Section>
          ) : (
            <Card>
              <CardContent className="py-6 text-sm text-muted-foreground">
                Ainda não há visitas registradas neste período. Os números aparecem aqui assim que alguém abrir o site publicado.
              </CardContent>
            </Card>
          )}

          <Section title="Mapa de acessos" description="De onde as pessoas estão abrindo o site. Pontos maiores = mais visitantes; verdes = no site agora.">
            {places.length > 0 ? (
              <VisitorGlobe places={places} />
            ) : (
              <p className="text-sm text-muted-foreground">Localização indisponível no período (depende da hospedagem informar a cidade do visitante).</p>
            )}
          </Section>

          <Section title="Visitantes por dia" description={`Pessoas diferentes que abriram o site, por dia (${days} dias).`}>
            <DailyColumns label="Visitantes por dia" data={insights.daily.map((d) => ({ day: d.day, value: d.visitors }))} />
          </Section>

          <div className="grid gap-4 lg:grid-cols-2 print:grid-cols-2">
            <Section title="De onde vêm os visitantes" description="Rede social, buscador, anúncio ou acesso direto.">
              <BarList
                label="Origem dos visitantes"
                emptyText="Sem visitas no período."
                items={insights.sources.map((s) => ({
                  key: `${s.source}-${s.paid}`,
                  name: `${sourceLabel(s.source)}${s.paid ? " · anúncio" : ""}`,
                  value: s.visitors,
                  hint: `${share(s.visitors, sourceTotal)}%`,
                }))}
              />
            </Section>
            <Section title="Contatos por canal" description="Cliques em WhatsApp, telefone, e-mail, mapa e formulários.">
              <BarList
                label="Contatos por canal"
                emptyText="Nenhum contato registrado no período."
                items={insights.conversions.map((c) => ({ key: c.kind, name: conversionLabel(c.kind), value: c.count, hint: `${c.visitors} ${c.visitors === 1 ? "pessoa" : "pessoas"}` }))}
              />
            </Section>
            <Section title="Páginas mais vistas">
              <BarList
                label="Páginas mais vistas"
                emptyText="Sem visitas no período."
                items={insights.pages.map((pg) => ({
                  key: pg.path,
                  name: pages.find((x) => x.path === pg.path)?.title || pg.path,
                  value: pg.pageviews,
                  hint: `${share(pg.pageviews, pagesTotal)}%`,
                }))}
              />
            </Section>
            <Section title="Aparelhos" description={`Novos: ${(insights.newVisitors).toLocaleString("pt-BR")} · voltaram: ${returning.toLocaleString("pt-BR")}`}>
              <BarList
                label="Aparelhos"
                emptyText="Sem visitas no período."
                items={insights.devices.map((d) => ({ key: d.device, name: deviceLabel(d.device), value: d.visitors, hint: `${share(d.visitors, deviceTotal)}%` }))}
              />
            </Section>
            <Section title="Cidades" description="Aproximada pelo provedor de internet do visitante.">
              <BarList
                label="Cidades"
                emptyText="Localização indisponível (depende da hospedagem informar a cidade)."
                items={insights.cities.map((c) => ({
                  key: `${c.city}-${c.region}-${c.country}`,
                  name: [c.city, c.region, c.country && c.country !== "BR" ? c.country : null].filter(Boolean).join(" · "),
                  value: c.visitors,
                }))}
              />
            </Section>
            <Section title="Campanhas" description="Links com utm_campaign (anúncios, bio, cartão, QR code).">
              <BarList
                label="Campanhas"
                emptyText="Nenhuma campanha marcada. Use links com ?utm_campaign=nome para medir cada divulgação."
                items={insights.campaigns.map((c) => ({ key: `${c.campaign}-${c.source}`, name: c.source ? `${c.campaign} · ${sourceLabel(c.source)}` : c.campaign, value: c.visitors }))}
              />
            </Section>
            <Section title="Dias da semana" description="Páginas vistas por dia da semana.">
              <BarList label="Dias da semana" emptyText="Sem visitas no período." items={weekdays} />
            </Section>
            <Section title="Horários de pico" description="Horários com mais páginas vistas (horário de Brasília).">
              <BarList
                label="Horários de pico"
                emptyText="Sem visitas no período."
                items={hoursByCount.map((h) => ({ key: String(h.hour), name: `${String(h.hour).padStart(2, "0")}h – ${String((h.hour + 1) % 24).padStart(2, "0")}h`, value: h.pageviews }))}
              />
            </Section>
            <Section title="Elementos mais clicados" description="Botões e links que mais receberam cliques.">
              <BarList label="Elementos mais clicados" emptyText="Nenhum clique registrado no período." items={insights.clickTargets.map((c) => ({ key: c.target, name: c.target, value: c.clicks }))} />
            </Section>
            <Section title="Navegadores e sistemas">
              <BarList
                label="Navegadores e sistemas"
                emptyText="Sem visitas no período."
                items={[
                  ...insights.browsers.map((b) => ({ key: `b-${b.name}`, name: b.name, value: b.visitors })),
                  ...insights.systems.map((s) => ({ key: `s-${s.name}`, name: s.name, value: s.visitors })),
                ].sort((a, b) => b.value - a.value).slice(0, 8)}
              />
            </Section>
          </div>
        </>
      )}

      {doc && heatPage ? (
        <Section
          title="Mapa de calor"
          description={`Onde os visitantes clicaram${heatData ? ` · ${heatData.total.toLocaleString("pt-BR")} cliques` : ""}. As linhas mostram até onde as pessoas rolam a página.`}
          className="print:break-before-page"
        >
          <div className="grid gap-4">
            <div className="flex flex-wrap gap-2 print:hidden">
              {pages.length > 1 ? (
                <nav aria-label="Página" className="inline-flex flex-wrap rounded-lg border border-border bg-surface p-0.5">
                  {pages.map((pg) => (
                    <Link
                      key={pg.path}
                      href={period({ page: pg.path === "/" ? undefined : pg.path })}
                      aria-current={pg.path === path ? "page" : undefined}
                      className={cn("rounded-md px-3 py-1 text-sm text-muted-foreground hover:text-foreground", pg.path === path && "bg-surface-3 font-medium text-foreground")}
                      scroll={false}
                    >
                      {pg.title || pg.path}
                    </Link>
                  ))}
                </nav>
              ) : null}
              <nav aria-label="Aparelho" className="inline-flex rounded-lg border border-border bg-surface p-0.5">
                {DEVICES.map((d) => (
                  <Link
                    key={d}
                    href={period({ device: d === "mobile" ? undefined : d })}
                    aria-current={d === device ? "page" : undefined}
                    className={cn("rounded-md px-3 py-1 text-sm text-muted-foreground hover:text-foreground", d === device && "bg-surface-3 font-medium text-foreground")}
                    scroll={false}
                  >
                    {deviceLabel(d)}
                  </Link>
                ))}
              </nav>
              {heatData && heatData.total === 0 ? <Badge tone="neutral">Sem cliques neste aparelho e período</Badge> : null}
            </div>
            <div className={cn("mx-auto w-full", device === "mobile" ? "max-w-sm" : device === "tablet" ? "max-w-2xl" : "")}>
              <Heatmap
                theme={doc.theme}
                header={doc.globals.header}
                footer={doc.globals.footer}
                root={heatPage.root}
                device={device}
                points={heatData?.points ?? []}
                pageHeight={heatData?.pageHeight ?? 0}
                scrollReach={(heatData?.scrollReach ?? []).map((r) => ({ depth: r.depth, share: r.share ?? 0 }))}
              />
            </div>
            <p className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="h-2 w-24 rounded-full bg-gradient-to-r from-[rgb(253,186,116)] to-[rgb(194,65,12)]" aria-hidden /> poucos cliques → muitos cliques
              {heatData && heatData.sessions > 0 ? ` · rolagem medida em ${heatData.sessions.toLocaleString("pt-BR")} visitas` : ""}
            </p>
          </div>
        </Section>
      ) : null}

      <p className="text-xs text-muted-foreground">
        Métricas próprias, sem cookies: cada visitante é contado por um código anônimo que muda todo dia, sem guardar o IP. Robôs e visitantes
        com bloqueador de rastreamento não entram na contagem.
      </p>
    </div>
  )
}
