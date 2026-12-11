import type { SubscriptionStatus } from "@leadstudio/db"
import { can } from "@leadstudio/security"
import { Badge } from "@leadstudio/ui/badge"
import { Button } from "@leadstudio/ui/button"
import { Card } from "@leadstudio/ui/card"
import { EmptyState } from "@leadstudio/ui/empty-state"
import { Input } from "@leadstudio/ui/input"
import { PageHeader } from "@leadstudio/ui/page-header"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@leadstudio/ui/table"
import { Repeat } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { SubscriptionActions } from "@/components/billing/subscription-actions"
import { requireOrg } from "@/lib/auth"
import { formatPrice, SUBSCRIPTION_LABELS, SUBSCRIPTION_TONES, subscriptionLive } from "@/lib/billing/format"
import { createClient } from "@/lib/supabase/server"

export const metadata: Metadata = { title: "Assinaturas" }

const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short" })

const FILTERS: { key: string; label: string; statuses: SubscriptionStatus[] }[] = [
  { key: "todas", label: "Todas", statuses: ["incomplete", "trialing", "active", "past_due", "unpaid", "paused", "canceled", "incomplete_expired"] },
  { key: "ativas", label: "Ativas", statuses: ["active", "trialing"] },
  { key: "atrasadas", label: "Em atraso", statuses: ["past_due", "unpaid", "incomplete"] },
  { key: "encerradas", label: "Encerradas", statuses: ["canceled", "incomplete_expired", "paused"] },
  { key: "aguardando", label: "Checkout aberto", statuses: ["pending"] },
]

function nowMs(): number {
  return Date.now()
}

export default async function SubscriptionsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ status?: string; q?: string }>
}) {
  const { slug } = await params
  const ctx = await requireOrg(slug, "billing.read")
  const sp = await searchParams
  const filter = FILTERS.find((f) => f.key === sp.status) ?? FILTERS[0]!
  const q = (sp.q ?? "").trim().slice(0, 80)
  const canManage = can(ctx.role, "billing.manage")

  const supabase = await createClient()
  let query = supabase
    .from("subscriptions")
    .select(
      "id, status, amount_cents, billing_interval, customer_name, customer_email, current_period_end, trial_end, cancel_at_period_end, canceled_at, activated_at, grace_until, created_at, prototype_id, lead_id, prototype:prototypes(name, site_slug), lead:leads(name), plan:billing_plans(name)",
    )
    .eq("organization_id", ctx.org.id)
    .in("status", filter.statuses)
    .order("created_at", { ascending: false })
    .limit(200)
  if (q) {
    const term = q.replace(/[%_,()\\]/g, " ")
    query = query.or(`customer_name.ilike.%${term}%,customer_email.ilike.%${term}%`)
  }
  const [{ data, error }, { data: openInvoices }, { data: account }] = await Promise.all([
    query,
    supabase
      .from("billing_invoices")
      .select("subscription_id, hosted_invoice_url")
      .eq("organization_id", ctx.org.id)
      .eq("status", "open")
      .not("hosted_invoice_url", "is", null)
      .order("created_at", { ascending: false })
      .limit(500),
    supabase.from("billing_accounts").select("charges_enabled").eq("organization_id", ctx.org.id).maybeSingle(),
  ])
  if (error) throw new Error("Falha ao carregar assinaturas")
  const invoiceUrl = new Map<string, string>()
  for (const inv of openInvoices ?? []) {
    if (inv.subscription_id && inv.hosted_invoice_url && !invoiceUrl.has(inv.subscription_id)) invoiceUrl.set(inv.subscription_id, inv.hosted_invoice_url)
  }
  const now = nowMs()
  const base = `/o/${ctx.org.slug}`
  const href = (status: string) => {
    const p = new URLSearchParams()
    if (status !== "todas") p.set("status", status)
    if (q) p.set("q", q)
    const s = p.toString()
    return s ? `?${s}` : "?"
  }

  return (
    <div className="grid gap-6 [&>*]:min-w-0">
      <PageHeader
        title="Assinaturas"
        description="Sites assinados pelos clientes. O site fica no ar enquanto a assinatura está em dia ou dentro da carência."
        actions={
          <Button asChild variant="secondary" size="sm">
            <Link href={`${base}/finance`}>Ver financeiro</Link>
          </Button>
        }
      />
      {!account?.charges_enabled ? (
        <p className="rounded-lg border border-border bg-surface-2 px-4 py-3 text-sm text-muted-foreground">
          Os pagamentos ainda não estão ativos.{" "}
          <Link className="font-medium text-foreground underline underline-offset-4" href={`${base}/settings/billing`}>
            Conecte sua conta Stripe
          </Link>{" "}
          para receber assinaturas.
        </p>
      ) : null}

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav aria-label="Filtrar por situação" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <Button key={f.key} asChild size="sm" variant={f.key === filter.key ? "primary" : "ghost"}>
              <Link href={href(f.key)} aria-current={f.key === filter.key ? "page" : undefined}>
                {f.label}
              </Link>
            </Button>
          ))}
        </nav>
        <form role="search" className="flex w-full gap-2 sm:w-auto">
          {filter.key !== "todas" ? <input type="hidden" name="status" value={filter.key} /> : null}
          <label className="sr-only" htmlFor="sub-q">
            Buscar cliente
          </label>
          <Input id="sub-q" name="q" defaultValue={q} placeholder="Nome ou e-mail do cliente" className="h-9 min-w-0 flex-1 sm:w-64 sm:flex-none" />
          <Button type="submit" size="sm" variant="secondary">
            Buscar
          </Button>
        </form>
      </div>

      <Card>
        {data && data.length > 0 ? (
          <>
          <ul className="divide-y divide-border md:hidden" aria-label="Assinaturas">
            {data.map((s) => {
              const live = subscriptionLive(s, now)
              const ended = s.status === "canceled" || s.status === "incomplete_expired"
              const inGrace = live && s.status !== "active" && s.status !== "trialing"
              return (
                <li key={s.id} className="grid gap-2 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate font-medium">{s.customer_name || s.lead?.name || "—"}</div>
                      <div className="truncate text-xs text-muted-foreground">{s.customer_email ?? ""}</div>
                    </div>
                    {s.status === "pending" ? null : (
                      <SubscriptionActions
                        orgId={ctx.org.id}
                        subscriptionId={s.id}
                        canManage={canManage}
                        cancelScheduled={s.cancel_at_period_end}
                        ended={ended}
                        invoiceUrl={invoiceUrl.get(s.id) ?? null}
                      />
                    )}
                  </div>
                  <Link className="truncate text-sm hover:underline" href={`${base}/prototypes/${s.prototype_id}`}>
                    {s.prototype?.name ?? "Protótipo"}
                    {s.plan?.name ? <span className="text-muted-foreground"> · {s.plan.name}</span> : null}
                  </Link>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
                    <Badge tone={SUBSCRIPTION_TONES[s.status]}>{SUBSCRIPTION_LABELS[s.status]}</Badge>
                    <span className="font-medium tabular-nums">{formatPrice(s.amount_cents, s.billing_interval)}</span>
                    {!ended && !s.cancel_at_period_end && s.current_period_end ? (
                      <span className="text-xs text-muted-foreground">Próxima cobrança {date.format(new Date(s.current_period_end))}</span>
                    ) : null}
                  </div>
                  {inGrace && s.grace_until ? (
                    <span className="text-xs text-muted-foreground">No ar até {date.format(new Date(s.grace_until))}</span>
                  ) : s.cancel_at_period_end && !ended ? (
                    <span className="text-xs text-muted-foreground">Cancela no fim do período</span>
                  ) : s.status === "trialing" && s.trial_end ? (
                    <span className="text-xs text-muted-foreground">Teste grátis até {date.format(new Date(s.trial_end))}</span>
                  ) : !live && s.activated_at && !ended ? (
                    <span className="text-xs text-danger-text">Site fora do ar</span>
                  ) : null}
                </li>
              )
            })}
          </ul>
          <div className="hidden md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cliente</TableHead>
                <TableHead>Site</TableHead>
                <TableHead>Valor</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead className="hidden md:table-cell">Próxima cobrança</TableHead>
                <TableHead className="hidden lg:table-cell">Desde</TableHead>
                <TableHead className="w-10">
                  <span className="sr-only">Ações</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((s) => {
                const live = subscriptionLive(s, now)
                const ended = s.status === "canceled" || s.status === "incomplete_expired"
                const inGrace = live && s.status !== "active" && s.status !== "trialing"
                return (
                  <TableRow key={s.id}>
                    <TableCell className="max-w-56">
                      <div className="truncate font-medium">{s.customer_name || s.lead?.name || "—"}</div>
                      <div className="truncate text-xs text-muted-foreground">{s.customer_email ?? ""}</div>
                    </TableCell>
                    <TableCell className="max-w-56">
                      <Link className="block truncate hover:underline" href={`${base}/prototypes/${s.prototype_id}`}>
                        {s.prototype?.name ?? "Protótipo"}
                      </Link>
                      <div className="truncate text-xs text-muted-foreground">
                        {s.plan?.name ?? ""}
                        {s.lead_id ? (
                          <>
                            {s.plan?.name ? " · " : ""}
                            <Link className="hover:underline" href={`${base}/leads/${s.lead_id}`}>
                              ver lead
                            </Link>
                          </>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap tabular-nums">{formatPrice(s.amount_cents, s.billing_interval)}</TableCell>
                    <TableCell>
                      <div className="flex flex-col items-start gap-1">
                        <Badge tone={SUBSCRIPTION_TONES[s.status]}>{SUBSCRIPTION_LABELS[s.status]}</Badge>
                        {inGrace && s.grace_until ? (
                          <span className="text-xs text-muted-foreground">No ar até {date.format(new Date(s.grace_until))}</span>
                        ) : s.cancel_at_period_end && !ended ? (
                          <span className="text-xs text-muted-foreground">Cancela no fim do período</span>
                        ) : s.status === "trialing" && s.trial_end ? (
                          <span className="text-xs text-muted-foreground">Teste grátis até {date.format(new Date(s.trial_end))}</span>
                        ) : !live && s.activated_at && !ended ? (
                          <span className="text-xs text-danger-text">Site fora do ar</span>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap text-muted-foreground tabular-nums md:table-cell">
                      {!ended && !s.cancel_at_period_end && s.current_period_end ? date.format(new Date(s.current_period_end)) : "—"}
                    </TableCell>
                    <TableCell className="hidden whitespace-nowrap text-muted-foreground tabular-nums lg:table-cell">
                      {date.format(new Date(s.activated_at ?? s.created_at))}
                    </TableCell>
                    <TableCell>
                      {s.status === "pending" ? null : (
                        <SubscriptionActions
                          orgId={ctx.org.id}
                          subscriptionId={s.id}
                          canManage={canManage}
                          cancelScheduled={s.cancel_at_period_end}
                          ended={ended}
                          invoiceUrl={invoiceUrl.get(s.id) ?? null}
                        />
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          </div>
          </>
        ) : (
          <EmptyState
            icon={<Repeat />}
            title={q || filter.key !== "todas" ? "Nenhuma assinatura encontrada" : "Nenhuma assinatura ainda"}
            description="Envie uma proposta com o link do protótipo: o cliente assina pelo botão “Quero este site”."
          />
        )}
      </Card>
    </div>
  )
}
