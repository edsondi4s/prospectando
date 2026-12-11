import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@leadstudio/ui/card"
import { EmptyState } from "@leadstudio/ui/empty-state"
import { PageHeader } from "@leadstudio/ui/page-header"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@leadstudio/ui/table"
import { Download, ReceiptText } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { RevenueChart } from "@/components/billing/revenue-chart"
import { requireOrg } from "@/lib/auth"
import { INVOICE_LABELS, INVOICE_TONES, summarizeFinance } from "@/lib/billing/finance"
import { formatCents } from "@/lib/billing/format"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Financeiro" }

const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short" })


/** Server Component: avaliado uma vez por requisição. */
function sinceIso(months: number): string {
  const d = new Date()
  d.setUTCMonth(d.getUTCMonth() - months, 1)
  return d.toISOString()
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className="text-2xl font-semibold tabular-nums">{value}</CardTitle>
      </CardHeader>
      {hint ? <CardContent className="pt-1 text-xs text-muted-foreground">{hint}</CardContent> : null}
    </Card>
  )
}

export default async function FinancePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await requireOrg(slug, "billing.read")
  const supabase = await createClient()
  const base = `/o/${ctx.org.slug}`

  const [subsRes, invRes, recentRes] = await Promise.all([
    supabase
      .from("subscriptions")
      .select("status, amount_cents, billing_interval, activated_at, canceled_at")
      .eq("organization_id", ctx.org.id)
      .neq("status", "pending")
      .limit(5000),
    supabase
      .from("billing_invoices")
      .select("status, amount_due_cents, amount_paid_cents, attempt_count, paid_at, created_at")
      .eq("organization_id", ctx.org.id)
      .or(`created_at.gte.${sinceIso(13)},status.eq.open`)
      .limit(10000),
    supabase
      .from("billing_invoices")
      .select("id, status, number, amount_due_cents, amount_paid_cents, hosted_invoice_url, paid_at, created_at, subscription:subscriptions(customer_name, customer_email, prototype_id, prototype:prototypes(name))")
      .eq("organization_id", ctx.org.id)
      .order("created_at", { ascending: false })
      .limit(50),
  ])
  if (subsRes.error || invRes.error || recentRes.error) throw new Error("Falha ao carregar o financeiro")
  const f = summarizeFinance(subsRes.data ?? [], invRes.data ?? [])
  const recent = recentRes.data ?? []
  const diff = f.receivedThisMonthCents - f.receivedLastMonthCents

  return (
    <div className="grid gap-6 [&>*]:min-w-0">
      <PageHeader
        title="Financeiro"
        description="Receita das assinaturas de sites, conciliada com o Stripe. Valores brutos, antes das taxas do Stripe."
        actions={
          <>
            <Button asChild variant="secondary" size="sm">
              <Link href={`${base}/subscriptions`}>Assinaturas</Link>
            </Button>
            <Button asChild variant="secondary" size="sm">
              <a href={`${base}/finance/export`} download>
                <Download aria-hidden /> Exportar CSV
              </a>
            </Button>
          </>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Receita recorrente mensal (MRR)" value={formatCents(f.mrrCents)} hint={`ARR ${formatCents(f.mrrCents * 12)}`} />
        <Stat
          label="Recebido neste mês"
          value={formatCents(f.receivedThisMonthCents)}
          hint={`${diff >= 0 ? "+" : "−"}${formatCents(Math.abs(diff))} em relação ao mês anterior`}
        />
        <Stat
          label="Em aberto"
          value={formatCents(f.openCents)}
          hint={f.overdueCents > 0 ? `${formatCents(f.overdueCents)} com cobrança recusada · ${f.overdueCount} em atraso` : "Nenhuma cobrança recusada"}
        />
        <Stat
          label="Assinaturas ativas"
          value={f.activeCount.toLocaleString("pt-BR")}
          hint={`Ticket médio ${formatCents(f.averageTicketCents)} · ${f.newThisMonth} novas e ${f.canceledThisMonth} canceladas no mês`}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Recebido por mês</CardTitle>
          <CardDescription>Faturas pagas nos últimos 12 meses.</CardDescription>
        </CardHeader>
        <CardContent>
          <RevenueChart data={f.monthly} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Faturas recentes</CardTitle>
        </CardHeader>
        {recent.length > 0 ? (
          <>
          <ul className="divide-y divide-border border-t border-border md:hidden" aria-label="Faturas recentes">
            {recent.map((inv) => (
              <li key={inv.id} className="grid gap-1.5 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{inv.subscription?.customer_name || "—"}</div>
                    <div className="truncate text-xs text-muted-foreground">
                      {inv.subscription?.prototype?.name ?? inv.subscription?.customer_email ?? ""}
                    </div>
                  </div>
                  <span className="shrink-0 font-medium tabular-nums">
                    {formatCents(inv.status === "paid" ? inv.amount_paid_cents : inv.amount_due_cents)}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  <Badge tone={INVOICE_TONES[inv.status]}>{INVOICE_LABELS[inv.status]}</Badge>
                  <span className="tabular-nums">{date.format(new Date(inv.paid_at ?? inv.created_at))}</span>
                  {inv.hosted_invoice_url ? (
                    <a className="text-foreground hover:underline" href={inv.hosted_invoice_url} target="_blank" rel="noreferrer">
                      Ver fatura {inv.number ?? ""}
                    </a>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
          <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Data</TableHead>
                <TableHead>Cliente</TableHead>
                <TableHead className="hidden md:table-cell">Site</TableHead>
                <TableHead className="text-right">Valor</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead className="hidden lg:table-cell">Fatura</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {recent.map((inv) => (
                <TableRow key={inv.id}>
                  <TableCell className="whitespace-nowrap text-muted-foreground tabular-nums">{date.format(new Date(inv.paid_at ?? inv.created_at))}</TableCell>
                  <TableCell className="max-w-56">
                    <div className="truncate font-medium">{inv.subscription?.customer_name || "—"}</div>
                    <div className="truncate text-xs text-muted-foreground">{inv.subscription?.customer_email ?? ""}</div>
                  </TableCell>
                  <TableCell className="hidden max-w-56 truncate md:table-cell">
                    {inv.subscription?.prototype_id ? (
                      <Link className="hover:underline" href={`${base}/prototypes/${inv.subscription.prototype_id}`}>
                        {inv.subscription.prototype?.name ?? "Protótipo"}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="text-right whitespace-nowrap tabular-nums">
                    {formatCents(inv.status === "paid" ? inv.amount_paid_cents : inv.amount_due_cents)}
                  </TableCell>
                  <TableCell>
                    <Badge tone={INVOICE_TONES[inv.status]}>{INVOICE_LABELS[inv.status]}</Badge>
                  </TableCell>
                  <TableCell className="hidden lg:table-cell">
                    {inv.hosted_invoice_url ? (
                      <a className="text-sm hover:underline" href={inv.hosted_invoice_url} target="_blank" rel="noreferrer">
                        {inv.number ?? "Abrir"}
                      </a>
                    ) : (
                      <span className="text-muted-foreground">{inv.number ?? "—"}</span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          </div>
          </>
        ) : (
          <EmptyState icon={<ReceiptText />} title="Nenhuma fatura ainda" description="As faturas aparecem aqui quando o Stripe cobra as assinaturas." />
        )}
      </Card>
    </div>
  )
}
