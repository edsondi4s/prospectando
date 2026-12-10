import { cn } from "@leadstudio/ui/cn"
import { Alert } from "@leadstudio/ui/alert"
import { Card, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { ArrowLeft, ExternalLink } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { z } from "zod"
import { CatalogManager } from "@/components/catalog/catalog-manager"
import { CatalogAccessToggle } from "@/components/client-portal/catalog-access-toggle"
import { ClientSiteEditor } from "@/components/client-portal/client-site-editor"
import { ClientSubscriptionCard } from "@/components/client-portal/client-subscription-card"
import { DailyColumns } from "@/components/dashboard/charts"
import { catalogEntries, loadCatalog } from "@/lib/catalog"
import { snapshotDocument } from "@/lib/public-site"
import { publicSiteUrl } from "@/lib/site-host"
import { conversionLabel, currentTotals, parseInsights } from "@/lib/site-insights"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

export const metadata: Metadata = { title: "Meu site" }

const TABS = [
  { id: "site", label: "Textos, fotos e contato" },
  { id: "catalogo", label: "Catálogo" },
  { id: "visitas", label: "Visitas" },
  { id: "assinatura", label: "Assinatura" },
] as const
type TabId = (typeof TABS)[number]["id"]

const siteSchema = z.object({
  prototypeId: z.string(),
  organizationId: z.string(),
  name: z.string(),
  agencyName: z.string(),
  siteSlug: z.string().nullable(),
  publishedVersionId: z.string().nullable(),
  document: z.unknown(),
})

export default async function ClientSitePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ aba?: string }> }) {
  const { id } = await params
  const { aba } = await searchParams
  if (!uuidSchema.safeParse(id).success) notFound()
  const tab: TabId = TABS.some((t) => t.id === aba) ? (aba as TabId) : "site"
  const supabase = await createClient()
  const { data: raw, error } = await supabase.rpc("client_site", { p_prototype: id })
  const parsed = siteSchema.safeParse(raw)
  if (error || !parsed.success) notFound()
  const site = parsed.data
  const url = site.publishedVersionId ? publicSiteUrl({ slug: site.siteSlug }) : null
  const [rows, catalogAccess] = await Promise.all([
    loadCatalog(supabase, id),
    tab === "catalogo" ? supabase.rpc("client_catalog_access", { p_prototype: id }) : Promise.resolve({ data: null }),
  ])

  return (
    <div className="grid gap-6">
      <div className="grid gap-2">
        <Link href="/cliente" className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft aria-hidden className="size-4" /> Meus sites
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-medium tracking-[-0.02em]">{site.name}</h1>
            <p className="text-sm text-muted-foreground">Site feito por {site.agencyName}</p>
          </div>
          {url ? (
            <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground">
              Ver site no ar <ExternalLink aria-hidden className="size-3.5" />
            </a>
          ) : null}
        </div>
      </div>

      <nav aria-label="Seções do painel" className="flex gap-1 overflow-x-auto border-b border-border">
        {TABS.map((t) => (
          <Link key={t.id} href={`/cliente/${id}${t.id === "site" ? "" : `?aba=${t.id}`}`} aria-current={tab === t.id ? "page" : undefined}
            className={cn("-mb-px whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground", tab === t.id && "border-primary font-medium text-foreground")}>
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "site" ? <SiteTab site={site} catalog={catalogEntries(rows)} /> : null}
      {tab === "catalogo" ? (
        <div className="grid gap-4">
          <CatalogAccessToggle prototypeId={id} agencyName={site.agencyName} allowed={catalogAccess.data === true} />
          <CatalogManager orgId={site.organizationId} prototypeId={id} items={rows} hasSection={hasCatalogSection(site)} audience="client" />
        </div>
      ) : null}
      {tab === "visitas" ? <VisitsTab prototypeId={id} published={Boolean(site.publishedVersionId)} /> : null}
      {tab === "assinatura" ? <SubscriptionTab prototypeId={id} agencyName={site.agencyName} /> : null}
    </div>
  )
}

function hasCatalogSection(site: z.infer<typeof siteSchema>): boolean {
  const doc = site.document ? snapshotDocument(site.document, site.prototypeId) : null
  return !doc || doc.pages.some((p) => (p.root.children ?? []).some((n) => n.type === "section" && n.props.source?.kind === "catalog"))
}

function SiteTab({ site, catalog }: { site: z.infer<typeof siteSchema>; catalog: ReturnType<typeof catalogEntries> }) {
  if (!site.publishedVersionId || !site.document) {
    return <Alert tone="info">O site ainda não foi publicado pela agência. Assim que ele estiver no ar, você poderá editar os textos, as fotos e os dados de contato aqui. O catálogo já pode ser preenchido.</Alert>
  }
  const doc = snapshotDocument(site.document, site.prototypeId)
  if (!doc) return <Alert tone="danger">Não foi possível abrir o site. Fale com a agência.</Alert>
  return <ClientSiteEditor orgId={site.organizationId} prototypeId={site.prototypeId} versionId={site.publishedVersionId} document={doc} catalog={catalog} />
}

async function VisitsTab({ prototypeId, published }: { prototypeId: string; published: boolean }) {
  if (!published) return <Alert tone="info">As visitas começam a ser contadas quando o site for publicado.</Alert>
  const supabase = await createClient()
  const { data } = await supabase.rpc("site_insights", { p_prototype: prototypeId, p_days: 30, p_tz: "America/Sao_Paulo" })
  const insights = parseInsights(data)
  if (!insights) return <Alert tone="warning">Não foi possível carregar as visitas agora.</Alert>
  const totals = currentTotals(insights)
  const stats = [
    { label: "Visitantes", value: totals.visitors },
    { label: "Páginas vistas", value: totals.pageviews },
    { label: "Contatos (WhatsApp, ligação…)", value: totals.conversions },
  ]
  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">Últimos 30 dias.</p>
      <div className="grid gap-4 sm:grid-cols-3">
        {stats.map((s) => (
          <Card key={s.label}>
            <CardHeader>
              <CardDescription>{s.label}</CardDescription>
              <CardTitle className="text-3xl font-semibold tabular-nums">{s.value.toLocaleString("pt-BR")}</CardTitle>
            </CardHeader>
          </Card>
        ))}
      </div>
      <Card className="p-4">
        <DailyColumns label="Visitantes por dia" data={insights.daily.map((d) => ({ day: d.day, value: d.visitors }))} />
      </Card>
      {insights.conversions.length > 0 ? (
        <Card className="p-4">
          <h2 className="mb-2 text-sm font-medium">Como os visitantes entraram em contato</h2>
          <ul className="grid gap-1 text-sm">
            {insights.conversions.map((c) => (
              <li key={c.kind} className="flex justify-between gap-4"><span>{conversionLabel(c.kind)}</span><span className="tabular-nums">{c.count.toLocaleString("pt-BR")}</span></li>
            ))}
          </ul>
        </Card>
      ) : null}
    </div>
  )
}

const subscriptionSchema = z.object({
  status: z.string(),
  amountCents: z.number(),
  interval: z.string(),
  currentPeriodEnd: z.string().nullable(),
  cancelAtPeriodEnd: z.boolean(),
  canceledAt: z.string().nullable(),
  planName: z.string().nullable(),
})

async function SubscriptionTab({ prototypeId, agencyName }: { prototypeId: string; agencyName: string }) {
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("client_subscription", { p_prototype: prototypeId })
  if (error) return <Alert tone="warning">Não foi possível carregar a assinatura agora.</Alert>
  const parsed = data ? subscriptionSchema.safeParse(data) : null
  return <ClientSubscriptionCard prototypeId={prototypeId} agencyName={agencyName} subscription={parsed?.success ? parsed.data : null} />
}
