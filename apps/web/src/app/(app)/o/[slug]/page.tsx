import { can, ROLE_LABELS } from "@leadstudio/security"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { cn } from "@leadstudio/ui/cn"
import { PageHeader } from "@leadstudio/ui/page-header"
import { AlarmClock, CheckCircle2, CircleSlash, Radar, ShieldAlert } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { z } from "zod"
import { BarList, DailyColumns } from "@/components/dashboard/charts"
import { type GlobePoint, LeadGlobe } from "@/components/dashboard/lead-globe"
import { requireOrg } from "@/lib/auth"
import { integrationStatuses } from "@/lib/integrations"
import { SOURCE_LABELS } from "@/lib/leads"
import { getMyProfile } from "@/lib/profile"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Dashboard" }

const RANGES = [7, 30, 90] as const

const metricsSchema = z.object({
  range_days: z.number(),
  totals: z.object({
    leads: z.number(),
    new_in_range: z.number(),
    without_website: z.number(),
    avg_score: z.number(),
    won: z.number(),
    lost: z.number(),
    won_in_range: z.number(),
  }),
  stages: z.array(z.object({ id: z.string(), kind: z.string(), name: z.string(), count: z.number() })),
  niches: z.array(z.object({ niche: z.string(), count: z.number() })),
  daily: z.array(z.object({ day: z.string(), created: z.number() })),
  sources: z.array(z.object({ source: z.string(), count: z.number() })),
})

const dateTime = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" })

function pct(part: number, whole: number): string {
  if (whole === 0) return "—"
  return `${Math.round((part / whole) * 100).toLocaleString("pt-BR")}%`
}

type Located = { id: string; city: string | null; state: string | null; latitude: number | null; longitude: number | null }

/** Agrupa pontos próximos (~5 km) para o globo não ficar pesado. */
function toPoints(rows: Located[], kind: GlobePoint["kind"]): GlobePoint[] {
  const groups = new Map<string, GlobePoint>()
  for (const r of rows) {
    if (r.latitude == null || r.longitude == null) continue
    const key = `${Math.round(r.latitude * 20)}:${Math.round(r.longitude * 20)}`
    const city = [r.city, r.state].filter(Boolean).join(" · ") || "Sem cidade"
    const g = groups.get(key)
    if (g) g.count += 1
    else groups.set(key, { lat: r.latitude, lng: r.longitude, count: 1, city, kind })
  }
  return [...groups.values()]
}

/** Server Component: avaliado uma vez por requisição. */
function isPast(iso: string): boolean {
  return new Date(iso).getTime() < Date.now()
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-3xl font-semibold">{value}</CardTitle>
      </CardHeader>
      {hint ? <CardContent className="pt-1 text-xs text-muted-foreground">{hint}</CardContent> : null}
    </Card>
  )
}

export default async function DashboardPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ range?: string }>
}) {
  const { slug } = await params
  const ctx = await requireOrg(slug, "dashboard.read")
  const { range: rangeParam } = await searchParams
  const range = RANGES.find((r) => String(r) === rangeParam) ?? 30
  const supabase = await createClient()
  const base = `/o/${ctx.org.slug}`

  const [metricsResult, reminders, profile] = await Promise.all([
    supabase.rpc("dashboard_metrics", { p_org: ctx.org.id, p_days: range }),
    supabase
      .from("reminders")
      .select("id, remind_at, note, lead:leads!inner(id, name)")
      .eq("organization_id", ctx.org.id)
      .eq("user_id", ctx.user.id)
      .is("done_at", null)
      .is("lead.deleted_at", null)
      .order("remind_at")
      .limit(8),
    getMyProfile(),
  ])
  const showClients = can(ctx.role, "billing.read")
  const [located, clientSubs] = await Promise.all([
    supabase
      .from("leads")
      .select("id, city, state, latitude, longitude")
      .eq("organization_id", ctx.org.id)
      .is("deleted_at", null)
      .not("latitude", "is", null)
      .limit(5000),
    showClients
      ? supabase
          .from("subscriptions")
          .select("lead:leads!inner(id, city, state, latitude, longitude)")
          .eq("organization_id", ctx.org.id)
          .in("status", ["active", "trialing", "past_due"])
          .limit(2000)
      : Promise.resolve({ data: [] as { lead: Located }[] }),
  ])
  const clientLeads = (clientSubs.data ?? []).map((s) => s.lead as Located)
  const clientIds = new Set(clientLeads.map((l) => l.id))
  const globePoints = [
    ...toPoints((located.data ?? []).filter((l) => !clientIds.has(l.id)), "lead"),
    ...toPoints(clientLeads, "client"),
  ]
  const parsed = metricsSchema.safeParse(metricsResult.data)
  if (!parsed.success) throw new Error("Falha ao carregar métricas")
  const m = parsed.data
  const closed = m.totals.won + m.totals.lost
  const firstName = profile?.full_name?.split(" ")[0]
  const isAdmin = ctx.role === "admin"
  const pending = isAdmin ? (await integrationStatuses()).filter((i) => i.state === "not_configured") : []

  return (
    <div className="grid gap-6">
      <PageHeader
        title={firstName ? `Olá, ${firstName}` : "Dashboard"}
        description={`${ctx.org.name} · você atua como ${ROLE_LABELS[ctx.role]}.`}
        actions={
          <nav aria-label="Período" className="inline-flex rounded-lg border border-border bg-surface p-0.5">
            {RANGES.map((r) => (
              <Link
                key={r}
                href={r === 30 ? base : `${base}?range=${r}`}
                aria-current={r === range ? "page" : undefined}
                className={cn(
                  "rounded-md px-3 py-1 text-sm text-muted-foreground transition-colors hover:text-foreground",
                  r === range && "bg-surface-3 font-medium text-foreground",
                )}
              >
                {r} dias
              </Link>
            ))}
          </nav>
        }
      />

      {m.totals.leads === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-start gap-3 py-6 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="font-medium">Comece encontrando seus primeiros leads</p>
              <p className="text-sm text-muted-foreground">Busque empresas por nicho e região e importe as melhores oportunidades.</p>
            </div>
            {can(ctx.role, "prospecting.run") ? (
              <Button asChild>
                <Link href={`${base}/prospecting`}>
                  <Radar aria-hidden /> Prospectar
                </Link>
              </Button>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Leads ativos" value={m.totals.leads.toLocaleString("pt-BR")} hint={`Score médio ${m.totals.avg_score}`} />
        <Stat label={`Novos em ${range} dias`} value={m.totals.new_in_range.toLocaleString("pt-BR")} />
        <Stat
          label="Sem website"
          value={m.totals.without_website.toLocaleString("pt-BR")}
          hint={`${pct(m.totals.without_website, m.totals.leads)} da base`}
        />
        <Stat
          label="Taxa de conversão"
          value={pct(m.totals.won, closed)}
          hint={`${m.totals.won} convertidos · ${m.totals.lost} perdidos (${m.totals.won_in_range} no período)`}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Mapa de oportunidades</CardTitle>
          <CardDescription>{showClients ? "Onde estão seus leads e os clientes com assinatura ativa." : "Onde estão seus leads."}</CardDescription>
        </CardHeader>
        <CardContent className="pt-5">
          <LeadGlobe points={globePoints} showClients={showClients} />
        </CardContent>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card>
          <CardHeader>
            <CardTitle>Leads criados por dia</CardTitle>
            <CardDescription>Últimos {range} dias.</CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            <DailyColumns label="Leads criados" data={m.daily.map((d) => ({ day: d.day, value: d.created }))} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <AlarmClock aria-hidden className="size-4 text-muted-foreground" /> Meus lembretes
            </CardTitle>
          </CardHeader>
          <CardContent className="pt-5">
            {(reminders.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">Nenhum lembrete pendente.</p>
            ) : (
              <ul className="grid gap-2.5">
                {(reminders.data ?? []).map((r) => {
                  const overdue = isPast(r.remind_at)
                  return (
                    <li key={r.id} className="text-sm">
                      <Link href={`${base}/leads/${r.lead.id}`} className="font-medium hover:underline">
                        {r.lead.name}
                      </Link>
                      <p className="text-muted-foreground">{r.note}</p>
                      <p className="text-xs text-muted-foreground">
                        {dateTime.format(new Date(r.remind_at))}
                        {overdue ? (
                          <Badge tone="danger" className="ml-1.5">
                            Vencido
                          </Badge>
                        ) : null}
                      </p>
                    </li>
                  )
                })}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Funil do pipeline</CardTitle>
            <CardDescription>Leads ativos por estágio.</CardDescription>
          </CardHeader>
          <CardContent className="pt-5">
            <BarList
              label="Leads por estágio"
              emptyText="Nenhum lead no pipeline."
              items={m.stages.map((s) => ({ key: s.id, name: s.name, value: s.count, hint: pct(s.count, m.totals.leads) }))}
            />
            <Link href={`${base}/pipeline`} className="mt-4 inline-block text-sm text-primary-text hover:underline">
              Abrir pipeline
            </Link>
          </CardContent>
        </Card>
        <div className="grid content-start gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Principais nichos</CardTitle>
            </CardHeader>
            <CardContent className="pt-5">
              <BarList
                label="Leads por nicho"
                emptyText="Sem dados de nicho."
                items={m.niches.map((n) => ({ key: n.niche, name: n.niche, value: n.count }))}
              />
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Origem dos leads</CardTitle>
            </CardHeader>
            <CardContent className="pt-5">
              <BarList
                label="Leads por origem"
                emptyText="Sem leads."
                items={m.sources.map((s) => ({ key: s.source, name: SOURCE_LABELS[s.source] ?? s.source, value: s.count }))}
              />
            </CardContent>
          </Card>
        </div>
      </div>

      {isAdmin ? (
        <Card>
          <CardHeader>
            <CardTitle>Configuração da plataforma</CardTitle>
            <CardDescription>Integrações e segurança da organização.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 pt-5 text-sm">
            {pending.length === 0 ? (
              <p className="flex items-center gap-2">
                <CheckCircle2 aria-hidden className="size-4 text-success" /> Todas as integrações disponíveis estão configuradas.
              </p>
            ) : (
              <ul className="grid gap-2">
                {pending.map((i) => (
                  <li key={i.id} className="flex items-center gap-2">
                    <CircleSlash aria-hidden className="size-4 text-warning" />
                    <span>
                      <span className="font-medium">{i.name}</span> não configurado — {i.purpose.toLowerCase()}.
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {!ctx.org.requireMfa ? (
              <p className="flex items-center gap-2">
                <ShieldAlert aria-hidden className="size-4 text-warning" />
                <span>
                  MFA não é obrigatório para os membros.{" "}
                  <Link href={`${base}/settings`} className="text-primary-text underline underline-offset-2 hover:no-underline">
                    Ajustar
                  </Link>
                </span>
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  )
}
