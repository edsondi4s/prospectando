import { can } from "@leadstudio/security"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent } from "@leadstudio/ui/card"
import { cn } from "@leadstudio/ui/cn"
import { ArrowLeft, ExternalLink } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { href, InsightsReport, RANGES, TZ } from "@/components/sites/insights-report"
import { LiveRefresh, PrintButton } from "@/components/sites/insights-client"
import { requireOrg } from "@/lib/auth"
import { snapshotDocument } from "@/lib/public-site"
import { publicSiteUrl } from "@/lib/site-host"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

export const metadata: Metadata = { title: "Métricas do site" }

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

  const { data: proto } = await supabase
    .from("prototypes")
    .select("id, name, site_slug, published_version_id, published_at, lead:leads(name)")
    .eq("organization_id", ctx.org.id)
    .eq("id", id)
    .is("deleted_at", null)
    .maybeSingle()
  if (!proto) notFound()

  const [versionRes, domainsRes] = await Promise.all([
    proto.published_version_id
      ? supabase.from("prototype_versions").select("snapshot").eq("prototype_id", id).eq("id", proto.published_version_id).maybeSingle()
      : Promise.resolve({ data: null }),
    supabase.from("prototype_domains").select("hostname, verified_at").eq("prototype_id", id).eq("status", "active").order("verified_at").limit(1),
  ])
  const doc = versionRes.data ? snapshotDocument(versionRes.data.snapshot, id) : null
  const published = proto.published_version_id !== null
  const siteUrl = published ? publicSiteUrl({ slug: proto.site_slug, primaryHost: domainsRes.data?.[0]?.hostname ?? null }) : null
  const clientName = proto.lead?.name ?? proto.name
  const period = (extra: Record<string, string | number | undefined> = {}) =>
    href(`${base}/insights`, { days: days === 30 ? undefined : days, page: sp.page, device: sp.device, ...extra })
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

      <InsightsReport
        prototypeId={id}
        doc={doc}
        days={days}
        page={sp.page}
        device={sp.device}
        baseHref={`${base}/insights`}
      />
    </div>
  )
}
