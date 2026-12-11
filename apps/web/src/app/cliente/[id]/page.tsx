import { catalogExampleFor } from "@leadstudio/site-schema"
import { cn } from "@leadstudio/ui/cn"
import { Alert } from "@leadstudio/ui/alert"
import { ArrowLeft, ExternalLink } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { z } from "zod"
import { CatalogManager } from "@/components/catalog/catalog-manager"
import { CatalogAccessToggle } from "@/components/client-portal/catalog-access-toggle"
import { TrackingPanel } from "@/components/editor/tracking-panel"
import { loadTracking } from "@/lib/site-workspace"
import { EditorChooser } from "@/components/client-portal/editor-chooser"
import { ClientDomainPanel } from "@/components/client-portal/client-domain-panel"
import { ClientSiteEditor } from "@/components/client-portal/client-site-editor"
import { LiveRefresh } from "@/components/sites/insights-client"
import { href, InsightsReport, RANGES } from "@/components/sites/insights-report"
import { serverEnv } from "@/lib/env"
import { ClientSubscriptionCard } from "@/components/client-portal/client-subscription-card"
import { catalogEntries, loadCatalog } from "@/lib/catalog"
import { snapshotDocument } from "@/lib/public-site"
import { publicSiteUrl } from "@/lib/site-host"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

export const metadata: Metadata = { title: "Meu site" }

const TABS = [
  { id: "painel", label: "Painel" },
  { id: "dados", label: "Dados do negócio" },
  { id: "site", label: "Personalizar" },
  { id: "catalogo", label: "Catálogo" },
  { id: "dominio", label: "Domínio" },
  { id: "rastreamento", label: "Pixels e scripts" },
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

export default async function ClientSitePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ aba?: string; modo?: string; days?: string; page?: string; device?: string }>
}) {
  const { id } = await params
  const sp = await searchParams
  const aba = sp.aba === "visitas" ? "painel" : sp.aba
  if (!uuidSchema.safeParse(id).success) notFound()
  const tab: TabId = TABS.some((t) => t.id === aba) ? (aba as TabId) : "painel"
  const supabase = await createClient()
  const { data: raw, error } = await supabase.rpc("client_site", { p_prototype: id })
  const parsed = siteSchema.safeParse(raw)
  if (error || !parsed.success) notFound()
  const site = parsed.data
  const url = site.publishedVersionId ? publicSiteUrl({ slug: site.siteSlug }) : null
  const [rows, catalogAccess, advanced] = await Promise.all([
    loadCatalog(supabase, id),
    tab === "catalogo" ? supabase.rpc("client_catalog_access", { p_prototype: id }) : Promise.resolve({ data: null }),
    tab === "site" || tab === "rastreamento" ? supabase.rpc("client_advanced_editor_ok", { p_org: site.organizationId, p_prototype: id }) : Promise.resolve({ data: null }),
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
          <Link key={t.id} href={`/cliente/${id}${t.id === "painel" ? "" : `?aba=${t.id}`}`} aria-current={tab === t.id ? "page" : undefined}
            className={cn("-mb-px whitespace-nowrap border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground", tab === t.id && "border-primary font-medium text-foreground")}>
            {t.label}
          </Link>
        ))}
      </nav>

      {tab === "site" && sp.modo === "simples" ? (
        <div className="grid gap-4">
          <Link href={`/cliente/${id}?aba=site`} className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft aria-hidden className="size-4" /> Escolher outro editor
          </Link>
          <SiteTab site={site} catalog={catalogEntries(rows)} view="site" />
        </div>
      ) : null}
      {tab === "site" && sp.modo !== "simples" ? (
        <EditorChooser prototypeId={id} agencyName={site.agencyName} advancedEnabled={advanced.data === true} published={Boolean(site.publishedVersionId && site.document)} />
      ) : null}
      {tab === "dados" ? <SiteTab site={site} catalog={catalogEntries(rows)} view="business" /> : null}
      {tab === "catalogo" ? (
        <div className="grid gap-4">
          <CatalogAccessToggle prototypeId={id} agencyName={site.agencyName} allowed={catalogAccess.data === true} />
          <CatalogManager orgId={site.organizationId} prototypeId={id} items={rows} hasSection={hasCatalogSection(site)} audience="client" examples={catalogExampleFor(siteBusiness(site))} />
        </div>
      ) : null}
      {tab === "painel" ? <DashboardTab site={site} days={sp.days} page={sp.page} device={sp.device} url={url} /> : null}
      {tab === "rastreamento" ? <TrackingTab orgId={site.organizationId} prototypeId={id} advanced={advanced.data === true} /> : null}
      {tab === "dominio" ? <DomainTab prototypeId={id} published={Boolean(site.publishedVersionId)} /> : null}
      {tab === "assinatura" ? <SubscriptionTab prototypeId={id} agencyName={site.agencyName} /> : null}
    </div>
  )
}

function siteBusiness(site: z.infer<typeof siteSchema>) {
  const doc = site.document ? snapshotDocument(site.document, site.prototypeId) : null
  return doc?.business ?? { name: site.name }
}

function hasCatalogSection(site: z.infer<typeof siteSchema>): boolean {
  const doc = site.document ? snapshotDocument(site.document, site.prototypeId) : null
  return !doc || doc.pages.some((p) => (p.root.children ?? []).some((n) => n.type === "section" && n.props.source?.kind === "catalog"))
}

function SiteTab({ site, catalog, view }: { site: z.infer<typeof siteSchema>; catalog: ReturnType<typeof catalogEntries>; view: "site" | "business" }) {
  if (!site.publishedVersionId || !site.document) {
    return <Alert tone="info">O site ainda não está no ar. Ele é publicado automaticamente assim que o pagamento da assinatura é confirmado; depois disso, você poderá editar aqui. O catálogo já pode ser preenchido.</Alert>
  }
  const doc = snapshotDocument(site.document, site.prototypeId)
  if (!doc) return <Alert tone="danger">Não foi possível abrir o site. Fale com a agência.</Alert>
  return <ClientSiteEditor orgId={site.organizationId} prototypeId={site.prototypeId} versionId={site.publishedVersionId} document={doc} catalog={catalog} view={view} />
}

async function DashboardTab({ site, days: daysParam, page, device, url }: { site: z.infer<typeof siteSchema>; days?: string; page?: string; device?: string; url: string | null }) {
  if (!site.publishedVersionId) {
    return <Alert tone="info">As métricas começam a aparecer quando o site estiver no ar (ele é publicado automaticamente assim que o pagamento é confirmado).</Alert>
  }
  const days = RANGES.find((r) => String(r) === daysParam) ?? 30
  const doc = site.document ? snapshotDocument(site.document, site.prototypeId) : null
  const base = `/cliente/${site.prototypeId}`
  return (
    <div className="grid gap-6">
      <LiveRefresh />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">Como o seu site está indo nos últimos {days} dias.</p>
        <div className="flex flex-wrap items-center gap-2">
          <nav aria-label="Período" className="inline-flex rounded-lg border border-border bg-surface p-0.5">
            {RANGES.map((r) => (
              <Link
                key={r}
                href={href(base, { days: r === 30 ? undefined : r, page, device })}
                aria-current={r === days ? "page" : undefined}
                className={cn("rounded-md px-3 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground", r === days && "bg-surface-3 font-medium text-foreground")}
              >
                {r} dias
              </Link>
            ))}
          </nav>
          {url ? (
            <a href={url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground">
              Abrir site <ExternalLink aria-hidden className="size-3.5" />
            </a>
          ) : null}
        </div>
      </div>
      <InsightsReport prototypeId={site.prototypeId} doc={doc} days={days} page={page} device={device} baseHref={base} />
    </div>
  )
}

async function TrackingTab({ orgId, prototypeId, advanced }: { orgId: string; prototypeId: string; advanced: boolean }) {
  const supabase = await createClient()
  const tracking = await loadTracking(supabase, prototypeId, advanced)
  return (
    <div className="grid gap-4">
      {!advanced ? (
        <Alert tone="info">
          Pixels (Google Analytics, Meta, TikTok…) podem ser configurados aqui. Para adicionar scripts próprios (código), libere o editor avançado na aba{" "}
          <Link className="underline underline-offset-2" href={`/cliente/${prototypeId}?aba=site`}>Personalizar</Link>.
        </Alert>
      ) : (
        <Alert tone="warning">Scripts próprios rodam no seu site no ar e são de sua responsabilidade. Um código errado pode deixar o site lento ou com erros.</Alert>
      )}
      <div className="overflow-hidden rounded-xl border border-border bg-surface pb-3">
        <TrackingPanel
          orgId={orgId}
          prototypeId={prototypeId}
          integrations={tracking.integrations}
          scripts={tracking.scripts}
          canIntegrations
          canScripts={advanced}
          canApprove={advanced}
          audience="client"
        />
      </div>
    </div>
  )
}

async function DomainTab({ prototypeId, published }: { prototypeId: string; published: boolean }) {
  const supabase = await createClient()
  const { data, error } = await supabase
    .from("prototype_domains")
    .select("id, hostname, status, verification_token, last_error, last_checked_at")
    .eq("prototype_id", prototypeId)
    .order("created_at")
  if (error) return <Alert tone="warning">Não foi possível carregar os domínios agora.</Alert>
  const env = serverEnv()
  return (
    <ClientDomainPanel
      prototypeId={prototypeId}
      published={published}
      cnameTarget={env.SITES_CNAME_TARGET ?? null}
      aRecords={env.SITES_A_RECORDS?.split(",").map((ip) => ip.trim()).filter(Boolean) ?? []}
      domains={(data ?? []).map((d) => ({
        id: d.id,
        hostname: d.hostname,
        status: d.status,
        verificationToken: d.verification_token,
        lastError: d.last_error,
        lastCheckedAt: d.last_checked_at,
      }))}
    />
  )
}

const subscriptionSchema = z.object({
  status: z.string(),
  amountCents: z.number(),
  interval: z.string(),
  currentPeriodEnd: z.string().nullable(),
  cancelAtPeriodEnd: z.boolean(),
  trialEnd: z.string().nullable().optional(),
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
