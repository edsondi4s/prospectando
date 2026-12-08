import { requireOrg } from "@/lib/auth"
import { csvRow, INVOICE_LABELS } from "@/lib/billing/finance"
import { checkRateLimit } from "@/lib/rate-limit"
import { createClient } from "@/lib/supabase/server"

export const dynamic = "force-dynamic"

const money = (cents: number) => (cents / 100).toFixed(2).replace(".", ",")

/** Faturas da organização em CSV (separador ";", formato de planilha brasileira). */
export async function GET(_req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const ctx = await requireOrg(slug, "billing.read")
  if (!(await checkRateLimit("mutation", ctx.user.id))) return new Response("Muitas requisições. Tente em instantes.", { status: 429 })

  const supabase = await createClient()
  const { data, error } = await supabase
    .from("billing_invoices")
    .select(
      "stripe_invoice_id, number, status, amount_due_cents, amount_paid_cents, currency, period_start, period_end, paid_at, created_at, subscription:subscriptions(customer_name, customer_email, billing_interval, prototype:prototypes(name))",
    )
    .eq("organization_id", ctx.org.id)
    .order("created_at", { ascending: false })
    .limit(10000)
  if (error) return new Response("Falha ao exportar.", { status: 500 })

  const lines = [
    csvRow(["Criada em", "Paga em", "Número", "Situação", "Cliente", "E-mail", "Site", "Período início", "Período fim", "Valor devido", "Valor pago", "Moeda", "ID Stripe"]),
    ...(data ?? []).map((i) =>
      csvRow([
        i.created_at.slice(0, 10),
        i.paid_at?.slice(0, 10) ?? "",
        i.number,
        INVOICE_LABELS[i.status],
        i.subscription?.customer_name ?? "",
        i.subscription?.customer_email ?? "",
        i.subscription?.prototype?.name ?? "",
        i.period_start?.slice(0, 10) ?? "",
        i.period_end?.slice(0, 10) ?? "",
        money(i.amount_due_cents),
        money(i.amount_paid_cents),
        i.currency.toUpperCase(),
        i.stripe_invoice_id,
      ]),
    ),
  ]
  const stamp = new Date().toISOString().slice(0, 10)
  return new Response(`﻿${lines.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="faturas-${ctx.org.slug}-${stamp}.csv"`,
      "Cache-Control": "no-store",
    },
  })
}
