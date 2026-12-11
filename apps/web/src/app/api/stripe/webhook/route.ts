import { revalidateTag } from "next/cache"
import type Stripe from "stripe"
import { fetchAccountFlags, stripeClient } from "@/lib/billing/stripe"
import { invoicePayload, invoiceSubscriptionId, subscriptionPayload } from "@/lib/billing/stripe-map"
import { serverEnv } from "@/lib/env"
import { logger } from "@/lib/logger"
import { PUBLISHED_SITES_TAG } from "@/lib/public-site"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Webhook do Stripe Connect (eventos das contas conectadas das organizações).
 * - Assinatura conferida com STRIPE_WEBHOOK_SECRET (corpo bruto).
 * - Idempotente: cada evento é processado uma vez (tabela stripe_events).
 * - A organização é sempre deduzida da conta conectada do evento.
 */
export const dynamic = "force-dynamic"

type Admin = NonNullable<ReturnType<typeof createAdminClient>>

const SUBSCRIPTION_EVENTS = new Set([
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
])
const INVOICE_EVENTS = new Set([
  "invoice.created",
  "invoice.finalized",
  "invoice.updated",
  "invoice.paid",
  "invoice.payment_failed",
  "invoice.voided",
  "invoice.marked_uncollectible",
])

async function rpcOrThrow<T>(promise: PromiseLike<{ data: T; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await promise
  if (error) throw new Error(error.message)
  return data
}

async function syncSubscription(admin: Admin, stripe: Stripe, account: string, subscriptionId: string, extra: Parameters<typeof subscriptionPayload>[1] = {}) {
  const sub = await stripe.subscriptions.retrieve(subscriptionId, {}, { stripeAccount: account })
  await rpcOrThrow(admin.rpc("billing_sync_subscription", { p_account: account, p_data: subscriptionPayload(sub, extra) }))
}

/**
 * Teste grátis com taxa de implantação: a taxa não entra no checkout (seria
 * cobrada no primeiro dia). Ela é acrescentada à primeira fatura depois do
 * teste, enquanto essa fatura ainda é rascunho (~1 h antes da cobrança).
 */
async function addDeferredSetupFee(stripe: Stripe, account: string, invoice: Stripe.Invoice, subscriptionId: string) {
  if (invoice.status !== "draft" || invoice.billing_reason !== "subscription_cycle" || !invoice.id) return
  const sub = await stripe.subscriptions.retrieve(subscriptionId, {}, { stripeAccount: account })
  const cents = Number.parseInt(sub.metadata.setupFeeCents ?? "", 10)
  if (!Number.isInteger(cents) || cents <= 0 || sub.metadata.setupFeeBilled) return
  const customer = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id
  if (!customer) return
  await stripe.invoiceItems.create(
    { customer, invoice: invoice.id, amount: cents, currency: invoice.currency, description: "Implantação do site" },
    { stripeAccount: account, idempotencyKey: `setup-fee-${subscriptionId}` },
  )
  await stripe.subscriptions.update(subscriptionId, { metadata: { setupFeeBilled: invoice.id } }, { stripeAccount: account })
}

async function handle(event: Stripe.Event, admin: Admin, stripe: Stripe, account: string): Promise<boolean> {
  if (event.type === "customer.subscription.trial_will_end") {
    const sub = event.data.object
    await syncSubscription(admin, stripe, account, sub.id)
    await rpcOrThrow(admin.rpc("billing_trial_will_end", { p_account: account, p_subscription: sub.id }))
    return false
  }
  if (event.type === "account.updated") {
    // Conta criada pela API v2: a situação vem da própria conta, consultada na hora.
    const flags = await fetchAccountFlags(stripe, account)
    await rpcOrThrow(admin.rpc("billing_account_status", { p_account: account, p_charges: flags.charges, p_payouts: flags.payouts, p_details: flags.details }))
    return false
  }
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    const session = event.data.object
    if (session.mode !== "subscription" || !session.subscription) return false
    const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription.id
    await syncSubscription(admin, stripe, account, subscriptionId, {
      sessionId: session.id,
      name: session.customer_details?.name ?? null,
      email: session.customer_details?.email ?? null,
    })
    return true
  }
  if (SUBSCRIPTION_EVENTS.has(event.type)) {
    // Busca o estado atual (eventos podem chegar fora de ordem).
    const sub = event.data.object as Stripe.Subscription
    await syncSubscription(admin, stripe, account, sub.id)
    return true
  }
  if (INVOICE_EVENTS.has(event.type)) {
    const invoice = event.data.object as Stripe.Invoice
    const subscriptionId = invoiceSubscriptionId(invoice)
    if (!subscriptionId) return false
    if (event.type === "invoice.created") await addDeferredSetupFee(stripe, account, invoice, subscriptionId)
    // A assinatura primeiro (a fatura se liga a ela), depois a fatura.
    if (event.type === "invoice.paid" || event.type === "invoice.payment_failed") await syncSubscription(admin, stripe, account, subscriptionId)
    const payload = invoicePayload(invoice)
    if (payload) await rpcOrThrow(admin.rpc("billing_sync_invoice", { p_account: account, p_data: payload }))
    return event.type === "invoice.paid" || event.type === "invoice.payment_failed"
  }
  return false
}

export async function POST(request: Request): Promise<Response> {
  const stripe = stripeClient()
  const secret = serverEnv().STRIPE_WEBHOOK_SECRET
  const admin = createAdminClient()
  if (!stripe || !secret || !admin) return new Response("Cobrança não configurada.", { status: 503 })

  const signature = request.headers.get("stripe-signature")
  if (!signature) return new Response("Assinatura ausente.", { status: 400 })
  const body = await request.text()
  let event: Stripe.Event
  try {
    event = await stripe.webhooks.constructEventAsync(body, signature, secret)
  } catch {
    return new Response("Assinatura inválida.", { status: 400 })
  }

  // Só eventos de contas conectadas (cada organização tem a sua).
  const account = event.account
  if (!account) return Response.json({ received: true, ignored: "platform_event" })

  const { data: fresh, error: claimError } = await admin.rpc("billing_claim_event", { p_event: event.id, p_account: account, p_type: event.type })
  if (claimError) {
    logger.error({ err: claimError, eventId: event.id }, "stripe: falha ao registrar evento")
    return new Response("Erro temporário.", { status: 500 })
  }
  if (!fresh) return Response.json({ received: true, duplicate: true })

  try {
    const changedSite = await handle(event, admin, stripe, account)
    if (changedSite) revalidateTag(PUBLISHED_SITES_TAG, { expire: 0 })
    return Response.json({ received: true })
  } catch (error) {
    // Desfaz a marca para o Stripe reenviar o evento depois.
    await admin.rpc("billing_release_event", { p_event: event.id })
    logger.error({ err: error, eventId: event.id, type: event.type }, "stripe: falha ao processar evento")
    return new Response("Erro ao processar.", { status: 500 })
  }
}
