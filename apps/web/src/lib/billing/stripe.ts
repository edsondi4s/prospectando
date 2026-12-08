import "server-only"

import Stripe from "stripe"
import { serverEnv } from "../env"
import { accountFlags, type AccountFlags } from "./stripe-map"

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

/** Busca a conta conectada no Stripe e devolve a situação dela. */
export async function fetchAccountFlags(stripe: Stripe, accountId: string): Promise<AccountFlags> {
  const account = await stripe.v2.core.accounts.retrieve(accountId, { include: ["configuration.merchant", "requirements"] })
  return accountFlags(account)
}
