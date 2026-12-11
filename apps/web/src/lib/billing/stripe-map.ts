import type { SubscriptionStatus } from "@leadstudio/db"
import type Stripe from "stripe"

/** Metadados gravados no checkout (fallback quando a assinatura chega antes do registro). */
export interface CheckoutMetadata {
  prototypeId?: string
  planId?: string
  organizationId?: string
}

const STATUSES: SubscriptionStatus[] = ["incomplete", "trialing", "active", "past_due", "unpaid", "paused", "canceled", "incomplete_expired"]

export function mapStatus(status: string): SubscriptionStatus {
  return (STATUSES as string[]).includes(status) ? (status as SubscriptionStatus) : "incomplete"
}

const idOf = (value: string | { id: string } | null | undefined): string | null => (typeof value === "string" ? value : (value?.id ?? null))

/** Assinatura do Stripe → payload de `billing_sync_subscription`. */
export function subscriptionPayload(
  sub: Stripe.Subscription,
  extra: { sessionId?: string | null; name?: string | null; email?: string | null } = {},
): Record<string, string | number | boolean | null> {
  // O valor recorrente é a soma dos itens com cobrança recorrente (a taxa de implantação é avulsa).
  const items = sub.items.data
  const recurring = items.filter((i) => i.price.recurring)
  const amount = recurring.reduce((sum, i) => sum + (i.price.unit_amount ?? 0) * (i.quantity ?? 1), 0)
  const interval = recurring[0]?.price.recurring?.interval === "year" ? "year" : "month"
  const periodEnd = items.reduce<number | null>((max, i) => (max === null || i.current_period_end > max ? i.current_period_end : max), null)
  return {
    subscriptionId: sub.id,
    customerId: idOf(sub.customer),
    status: mapStatus(sub.status),
    sessionId: extra.sessionId ?? null,
    prototypeId: sub.metadata.prototypeId ?? null,
    planId: sub.metadata.planId ?? null,
    amountCents: amount,
    interval,
    periodEnd,
    cancelAtPeriodEnd: sub.cancel_at_period_end,
    trialEnd: sub.trial_end ?? null,
    canceledAt: sub.canceled_at ?? null,
    name: extra.name ?? null,
    email: extra.email ?? null,
  }
}

/** Id da assinatura de uma fatura (API nova: em `parent.subscription_details`). */
export function invoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  return idOf(invoice.parent?.subscription_details?.subscription ?? null)
}

/** Fatura do Stripe → payload de `billing_sync_invoice` (null para faturas sem assinatura). */
export function invoicePayload(invoice: Stripe.Invoice): Record<string, string | number | null> | null {
  const subscriptionId = invoiceSubscriptionId(invoice)
  if (!subscriptionId || !invoice.id || !invoice.status) return null
  return {
    invoiceId: invoice.id,
    subscriptionId,
    status: invoice.status,
    amountDue: invoice.amount_due,
    amountPaid: invoice.amount_paid,
    fee: 0,
    currency: invoice.currency,
    number: invoice.number,
    hostedUrl: invoice.hosted_invoice_url ?? null,
    attemptCount: invoice.attempt_count,
    periodStart: invoice.period_start,
    periodEnd: invoice.period_end,
    dueAt: invoice.due_date,
    paidAt: invoice.status_transitions.paid_at,
    createdAt: invoice.created,
  }
}

export interface AccountFlags {
  charges: boolean
  payouts: boolean
  details: boolean
}

/**
 * Situação da conta conectada (Accounts v2), no formato gravado no banco:
 * cartão ativo → pode cobrar; saldo com saques ativos → pode transferir;
 * nada pendente agora → dados enviados.
 */
export function accountFlags(account: Stripe.V2.Core.Account): AccountFlags {
  const caps = account.configuration?.merchant?.capabilities
  const charges = caps?.card_payments?.status === "active"
  const payouts = caps?.stripe_balance?.payouts?.status === "active"
  const due = account.requirements?.summary?.minimum_deadline?.status
  return { charges, payouts, details: charges || (due !== "currently_due" && due !== "past_due") }
}
