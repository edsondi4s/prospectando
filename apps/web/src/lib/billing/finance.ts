import type { BillingInterval, SubscriptionStatus } from "@leadstudio/db"
import { monthlyCents } from "./format"

export interface FinanceSubscription {
  status: SubscriptionStatus
  amount_cents: number
  billing_interval: BillingInterval
  activated_at: string | null
  canceled_at: string | null
}

export interface FinanceInvoice {
  status: "draft" | "open" | "paid" | "uncollectible" | "void"
  amount_due_cents: number
  amount_paid_cents: number
  attempt_count: number
  paid_at: string | null
  created_at: string
}

export interface FinanceSummary {
  /** Receita recorrente mensal das assinaturas ativas (anuais divididas por 12). */
  mrrCents: number
  activeCount: number
  averageTicketCents: number
  receivedThisMonthCents: number
  receivedLastMonthCents: number
  openCents: number
  overdueCents: number
  overdueCount: number
  newThisMonth: number
  canceledThisMonth: number
  /** Recebido por mês (mais antigo → atual), no fuso informado. */
  monthly: { month: string; label: string; cents: number }[]
}

const ACTIVE: SubscriptionStatus[] = ["active", "trialing"]
const OVERDUE: SubscriptionStatus[] = ["past_due", "unpaid"]

/** "2026-12" do instante no fuso dado. */
export function monthKey(iso: string | Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit" }).formatToParts(new Date(iso))
  const y = parts.find((p) => p.type === "year")?.value ?? "0000"
  const m = parts.find((p) => p.type === "month")?.value ?? "01"
  return `${y}-${m}`
}

function previousMonths(now: Date, count: number, timeZone: string): string[] {
  const [y, m] = monthKey(now, timeZone).split("-").map(Number) as [number, number]
  return Array.from({ length: count }, (_, i) => {
    const total = y * 12 + (m - 1) - (count - 1 - i)
    return `${String(Math.floor(total / 12))}-${String((total % 12) + 1).padStart(2, "0")}`
  })
}

const monthLabel = new Intl.DateTimeFormat("pt-BR", { month: "short", year: "2-digit", timeZone: "UTC" })

/** Indicadores do financeiro a partir do espelho local (assinaturas + faturas). */
export function summarizeFinance(
  subs: FinanceSubscription[],
  invoices: FinanceInvoice[],
  options: { now?: Date; timeZone?: string; months?: number } = {},
): FinanceSummary {
  const now = options.now ?? new Date()
  const tz = options.timeZone ?? "America/Sao_Paulo"
  const months = previousMonths(now, options.months ?? 12, tz)
  const current = months[months.length - 1] ?? monthKey(now, tz)
  const last = months[months.length - 2] ?? ""

  const active = subs.filter((s) => ACTIVE.includes(s.status))
  const mrrCents = active.reduce((sum, s) => sum + monthlyCents(s.amount_cents, s.billing_interval), 0)

  const byMonth = new Map<string, number>(months.map((m) => [m, 0]))
  let openCents = 0
  let overdueCents = 0
  for (const inv of invoices) {
    if (inv.status === "paid" && inv.paid_at) {
      const key = monthKey(inv.paid_at, tz)
      if (byMonth.has(key)) byMonth.set(key, (byMonth.get(key) ?? 0) + inv.amount_paid_cents)
    }
    if (inv.status === "open") {
      const due = Math.max(0, inv.amount_due_cents - inv.amount_paid_cents)
      openCents += due
      // Já houve tentativa de cobrança e falhou: atrasado.
      if (inv.attempt_count > 0) overdueCents += due
    }
  }

  return {
    mrrCents,
    activeCount: active.length,
    averageTicketCents: active.length ? Math.round(mrrCents / active.length) : 0,
    receivedThisMonthCents: byMonth.get(current) ?? 0,
    receivedLastMonthCents: byMonth.get(last) ?? 0,
    openCents,
    overdueCents,
    overdueCount: subs.filter((s) => OVERDUE.includes(s.status)).length,
    newThisMonth: subs.filter((s) => s.activated_at && monthKey(s.activated_at, tz) === current).length,
    canceledThisMonth: subs.filter((s) => s.status === "canceled" && s.canceled_at && monthKey(s.canceled_at, tz) === current).length,
    monthly: months.map((m) => ({ month: m, label: monthLabel.format(new Date(`${m}-15T12:00:00Z`)).replace(".", ""), cents: byMonth.get(m) ?? 0 })),
  }
}

/** Linha CSV segura (aspas e fórmulas neutralizadas para planilhas). */
export function csvRow(values: (string | number | null)[]): string {
  return values
    .map((v) => {
      let text = v === null ? "" : String(v)
      if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`
      return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
    })
    .join(";")
}

export const INVOICE_LABELS = { draft: "Rascunho", open: "Em aberto", paid: "Paga", uncollectible: "Incobrável", void: "Anulada" } as const
export const INVOICE_TONES = { draft: "neutral", open: "warning", paid: "success", uncollectible: "danger", void: "neutral" } as const
