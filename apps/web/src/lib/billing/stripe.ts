import "server-only"

import Stripe from "stripe"
import { serverEnv } from "../env"

let client: Stripe | null = null

/** Cliente Stripe da plataforma (null sem STRIPE_SECRET_KEY: cobrança desativada). */
export function stripeClient(): Stripe | null {
  const key = serverEnv().STRIPE_SECRET_KEY
  if (!key) return null
  client ??= new Stripe(key, { maxNetworkRetries: 2, timeout: 20_000, appInfo: { name: "LeadStudio AI" } })
  return client
}

/** Cobrança pronta para uso no servidor (chave do Stripe, webhook e chave do Supabase). */
export function billingConfigured(): { stripe: boolean; webhook: boolean; admin: boolean } {
  const env = serverEnv()
  return { stripe: Boolean(env.STRIPE_SECRET_KEY), webhook: Boolean(env.STRIPE_WEBHOOK_SECRET), admin: Boolean(env.SUPABASE_SECRET_KEY) }
}

/** Situação da conta conectada, no formato gravado no banco. */
export function accountFlags(account: Stripe.Account): { charges: boolean; payouts: boolean; details: boolean } {
  return { charges: account.charges_enabled ?? false, payouts: account.payouts_enabled ?? false, details: account.details_submitted ?? false }
}
