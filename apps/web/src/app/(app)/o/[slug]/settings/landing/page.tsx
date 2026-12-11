import { PageHeader } from "@leadstudio/ui/page-header"
import { cn } from "@leadstudio/ui/cn"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { LandingContent } from "@/components/landing/landing-content"
import { LandingSettingsForm } from "@/components/settings/landing-settings-form"
import { href, InsightsReport, RANGES } from "@/components/sites/insights-report"
import { requireOrg } from "@/lib/auth"
import { isLandingOrg, loadLandingPlans, loadLandingSettings } from "@/lib/landing"

export const metadata: Metadata = { title: "Landing page" }

const DESCRIPTION =
  "Encontre empresas sem presença digital, gere websites premium personalizados com IA e publique protótipos com domínio próprio."

export default async function LandingSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ days?: string; device?: string }>
}) {
  const { slug } = await params
  const sp = await searchParams
  const ctx = await requireOrg(slug, "org.manage")
  if (!isLandingOrg(ctx.org.slug)) notFound()
  const [settings, plans] = await Promise.all([loadLandingSettings(), loadLandingPlans()])
  const base = `/o/${ctx.org.slug}/settings/landing`
  const days = RANGES.find((r) => String(r) === sp.days) ?? 30

  return (
    <div className="grid gap-6 [&>*]:min-w-0">
      <PageHeader
        title="Landing page"
        description="Pixels, scripts e métricas da página inicial do LeadStudio. Os preços da landing vêm dos planos ativos em Pagamentos."
      />
      <LandingSettingsForm orgId={ctx.org.id} initial={{ integrations: settings.integrations, scripts: settings.scripts, analytics: settings.analytics }} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold tracking-tight">Métricas da landing</h2>
        <nav aria-label="Período" className="inline-flex rounded-lg border border-border bg-surface p-0.5">
          {RANGES.map((r) => (
            <Link
              key={r}
              href={href(base, { days: r === 30 ? undefined : r, device: sp.device })}
              aria-current={r === days ? "page" : undefined}
              className={cn("rounded-md px-3 py-1 text-sm text-muted-foreground hover:text-foreground", r === days && "bg-surface-3 font-medium text-foreground")}
              scroll={false}
            >
              {r} dias
            </Link>
          ))}
        </nav>
      </div>
      <InsightsReport
        prototypeId=""
        doc={null}
        landing={{ page: <LandingContent description={DESCRIPTION} plans={plans} /> }}
        days={days}
        device={sp.device}
        baseHref={base}
      />
    </div>
  )
}
