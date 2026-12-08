import type { BillingInterval, SubscriptionStatus } from "@leadstudio/db"

const brl = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" })

/** Centavos → "R$ 99,90". */
export function formatCents(cents: number): string {
  return brl.format(cents / 100)
}

/** "R$ 99,90/mês" ou "R$ 999,00/ano". */
export function formatPrice(cents: number, interval: BillingInterval): string {
  return `${formatCents(cents)}/${interval === "year" ? "ano" : "mês"}`
}

/** "99,90" ou "99.90" ou "R$ 1.234,56" → centavos (null se inválido). */
export function parseMoneyToCents(input: string): number | null {
  const clean = input.replace(/[^\d,.-]/g, "").trim()
  if (!clean || clean.startsWith("-")) return null
  // Último separador com 1-2 dígitos depois é o decimal; os demais são milhares.
  const match = /^(.*?)(?:[.,](\d{1,2}))?$/.exec(clean)
  if (!match) return null
  const whole = (match[1] ?? "").replace(/[.,]/g, "")
  if (!/^\d*$/.test(whole) || (whole === "" && !match[2])) return null
  const cents = Number(whole || "0") * 100 + Number((match[2] ?? "0").padEnd(2, "0"))
  return Number.isSafeInteger(cents) ? cents : null
}

/** Receita mensal equivalente (plano anual dividido por 12). */
export function monthlyCents(cents: number, interval: BillingInterval): number {
  return interval === "year" ? Math.round(cents / 12) : cents
}

export const SUBSCRIPTION_LABELS: Record<SubscriptionStatus, string> = {
  pending: "Aguardando pagamento",
  incomplete: "Pagamento incompleto",
  trialing: "Em teste",
  active: "Ativa",
  past_due: "Pagamento atrasado",
  unpaid: "Não paga",
  paused: "Pausada",
  canceled: "Cancelada",
  incomplete_expired: "Expirada",
}

export const SUBSCRIPTION_TONES: Record<SubscriptionStatus, "success" | "warning" | "danger" | "neutral"> = {
  pending: "neutral",
  incomplete: "warning",
  trialing: "success",
  active: "success",
  past_due: "warning",
  unpaid: "danger",
  paused: "neutral",
  canceled: "neutral",
  incomplete_expired: "neutral",
}

/** Mesma regra do banco (app.subscription_live): o site fica no ar? */
export function subscriptionLive(
  s: { status: SubscriptionStatus; activated_at: string | null; grace_until: string | null },
  now: number = Date.now(),
): boolean {
  if (s.status === "active" || s.status === "trialing") return true
  return (
    (s.status === "past_due" || s.status === "unpaid" || s.status === "incomplete") &&
    s.activated_at !== null &&
    s.grace_until !== null &&
    new Date(s.grace_until).getTime() > now
  )
}
