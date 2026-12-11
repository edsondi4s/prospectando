"use server"

import { dbErrorMessage, toDbErrorCode } from "@leadstudio/db"
import { revalidatePath, updateTag } from "next/cache"
import Stripe from "stripe"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction } from "@/lib/auth"
import { fetchAccountFlags, stripeClient } from "@/lib/billing/stripe"
import { subscriptionPayload } from "@/lib/billing/stripe-map"
import { publicEnv } from "@/lib/env"
import { logger } from "@/lib/logger"
import { PUBLISHED_SITES_TAG } from "@/lib/public-site"
import { checkRateLimit } from "@/lib/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

const FORBIDDEN = failure("Você não tem permissão para esta ação.", { code: "forbidden" })
const NOT_CONFIGURED = failure("Pagamentos não configurados no servidor (STRIPE_SECRET_KEY e SUPABASE_SECRET_KEY).", { code: "not_configured" })

const orgOnly = z.object({ orgId: uuidSchema })

/**
 * "Conectar Stripe": cria (uma vez) a conta conectada da organização e devolve
 * o link do cadastro hospedado pelo Stripe. A organização preenche os dados
 * lá; nenhuma chave dela passa por aqui.
 */
export async function connectStripeAction(input: unknown): Promise<ActionResult<{ url: string }>> {
  const parsed = parseInput(orgOnly, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "billing.manage")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED
  const stripe = stripeClient()
  const admin = createAdminClient()
  if (!stripe || !admin) return NOT_CONFIGURED

  const supabase = await createClient()
  const { data: current } = await supabase.from("billing_accounts").select("stripe_account_id").eq("organization_id", ctx.org.id).maybeSingle()
  try {
    let accountId = current?.stripe_account_id ?? null
    if (!accountId) {
      // Accounts v2: conta com painel próprio do Stripe (a organização administra
      // tudo lá), taxas e perdas com a própria conta/Stripe, recebendo por cartão.
      const account = await stripe.v2.core.accounts.create({
        display_name: ctx.org.name.slice(0, 100),
        contact_email: ctx.user.email ?? undefined,
        identity: { country: "br" },
        dashboard: "full",
        defaults: {
          currency: "brl",
          locales: ["pt-BR"],
          responsibilities: { fees_collector: "stripe", losses_collector: "stripe" },
        },
        configuration: { merchant: { capabilities: { card_payments: { requested: true } } } },
        include: ["configuration.merchant", "requirements"],
        metadata: { organizationId: ctx.org.id },
      })
      accountId = account.id
      const { error } = await admin.rpc("billing_link_account", { p_org: ctx.org.id, p_account: accountId })
      if (error) {
        logger.error({ err: error }, "stripe: conta criada sem vínculo")
        return failure("Não foi possível salvar a conta. Tente novamente.")
      }
    }
    const base = `${publicEnv().NEXT_PUBLIC_APP_URL}/o/${ctx.org.slug}/settings/billing`
    const link = await stripe.v2.core.accountLinks.create({
      account: accountId,
      use_case: {
        type: "account_onboarding",
        account_onboarding: { refresh_url: `${base}?stripe=refresh`, return_url: `${base}?stripe=return` },
      },
    })
    return success({ url: link.url })
  } catch (error) {
    logger.error({ err: error }, "stripe: falha ao iniciar conexão")
    return failure(stripeErrorMessage(error))
  }
}

/**
 * Mensagem para o admin a partir do erro do Stripe. O texto do Stripe explica o
 * que falta na conta da plataforma (ex.: ativar o Connect) e não contém segredos.
 */
function stripeErrorMessage(error: unknown): string {
  if (error instanceof Stripe.errors.StripeAuthenticationError || (error as { statusCode?: unknown } | null)?.statusCode === 401) {
    return "A chave do Stripe (STRIPE_SECRET_KEY) foi recusada. Confira o valor na hospedagem e faça um novo deploy."
  }
  if (error instanceof Stripe.errors.StripeConnectionError) {
    return "O Stripe não respondeu. Tente novamente em instantes."
  }
  // Sem depender de instanceof/nomes de classe (a compilação encurta os nomes).
  if (error && typeof error === "object" && "message" in error && typeof error.message === "string") {
    const e = error as { message: string; code?: unknown; statusCode?: unknown; rawType?: unknown }
    const code = [e.rawType, e.code, e.statusCode].filter((v) => typeof v === "string" || typeof v === "number").join(" / ")
    return `O Stripe recusou o pedido${code ? ` (${code})` : ""}: ${(e.message || "sem detalhes").slice(0, 400)}`
  }
  const name = error instanceof Error ? error.name : typeof error
  return `Falha inesperada ao falar com o Stripe (${name}). Tente novamente; se continuar, envie esta mensagem ao suporte.`
}

/** Atualiza a situação da conta conectada (ao voltar do cadastro no Stripe). */
export async function refreshStripeAccount(orgId: string, options: { onlyIfPending?: boolean } = {}): Promise<void> {
  const ctx = await authorizeOrgAction(orgId, "billing.read")
  const stripe = stripeClient()
  const admin = createAdminClient()
  if (!ctx || !stripe || !admin) return
  const supabase = await createClient()
  const { data } = await supabase
    .from("billing_accounts")
    .select("stripe_account_id, charges_enabled, payouts_enabled, details_submitted")
    .eq("organization_id", ctx.org.id)
    .maybeSingle()
  if (!data?.stripe_account_id) return
  // Conta já liberada: o webhook mantém atualizado, sem consultar o Stripe a cada visita.
  if (options.onlyIfPending && data.charges_enabled && data.payouts_enabled && data.details_submitted) return
  try {
    const flags = await fetchAccountFlags(stripe, data.stripe_account_id)
    await admin.rpc("billing_account_status", { p_account: data.stripe_account_id, p_charges: flags.charges, p_payouts: flags.payouts, p_details: flags.details })
  } catch (error) {
    logger.warn({ err: error }, "stripe: não foi possível atualizar a conta")
  }
}

const planSchema = z.object({
  orgId: uuidSchema,
  planId: uuidSchema.nullable(),
  name: z.string().trim().min(2, "Dê um nome ao plano.").max(80),
  description: z.string().trim().max(300).default(""),
  amountCents: z.number().int().min(100, "Valor mínimo: R$ 1,00.").max(10_000_000),
  setupFeeCents: z.number().int().min(0).max(10_000_000).default(0),
  interval: z.enum(["month", "year"]),
  active: z.boolean().default(true),
  trialDays: z.number().int().min(0, "Use de 0 a 30 dias.").max(30, "Use de 0 a 30 dias.").default(0),
})

export async function savePlanAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = parseInput(planSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "billing.manage")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED
  const d = parsed.data
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("save_billing_plan", {
    p_org: ctx.org.id,
    p_plan: d.planId,
    p_name: d.name,
    p_description: d.description,
    p_amount_cents: d.amountCents,
    p_setup_fee_cents: d.setupFeeCents,
    p_interval: d.interval,
    p_active: d.active,
    p_trial_days: d.trialDays,
  })
  if (error || !data) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })
  revalidatePath(`/o/${ctx.org.slug}/settings/billing`)
  return success({ id: data }, d.planId ? "Plano atualizado." : "Plano criado.")
}

export async function setGraceDaysAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(z.object({ orgId: uuidSchema, days: z.number().int().min(0).max(30) }), input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "billing.manage")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED
  const supabase = await createClient()
  const { error } = await supabase.rpc("set_billing_grace_days", { p_org: ctx.org.id, p_days: parsed.data.days })
  if (error) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })
  revalidatePath(`/o/${ctx.org.slug}/settings/billing`)
  return success(undefined, "Carência atualizada.")
}

const prototypeBillingSchema = z.object({ orgId: uuidSchema, prototypeId: uuidSchema, planId: uuidSchema.nullable(), required: z.boolean() })

/** Plano oferecido no link do protótipo e se o site publicado exige assinatura. */
export async function setPrototypeBillingAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(prototypeBillingSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, "billing.read")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED
  const supabase = await createClient()
  const { error } = await supabase.rpc("set_prototype_billing", { p_prototype: parsed.data.prototypeId, p_plan: parsed.data.planId, p_required: parsed.data.required })
  if (error) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })
  updateTag(PUBLISHED_SITES_TAG)
  revalidatePath(`/o/${ctx.org.slug}/prototypes/${parsed.data.prototypeId}`)
  return success(undefined, "Cobrança do site atualizada.")
}

const subscriptionSchema = z.object({
  orgId: uuidSchema,
  subscriptionId: uuidSchema,
  /** period_end = cancela no fim do período pago; now = cancela já; resume = desfaz o cancelamento agendado; sync = busca no Stripe. */
  op: z.enum(["period_end", "now", "resume", "sync"]),
})

export async function manageSubscriptionAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(subscriptionSchema, input)
  if (!parsed.ok) return parsed.result
  const ctx = await authorizeOrgAction(parsed.data.orgId, parsed.data.op === "sync" ? "billing.read" : "billing.manage")
  if (!ctx) return FORBIDDEN
  if (!(await checkRateLimit("mutation", ctx.user.id))) return RATE_LIMITED
  const stripe = stripeClient()
  const admin = createAdminClient()
  if (!stripe || !admin) return NOT_CONFIGURED

  const supabase = await createClient()
  const [{ data: sub }, { data: acct }] = await Promise.all([
    supabase.from("subscriptions").select("stripe_subscription_id").eq("organization_id", ctx.org.id).eq("id", parsed.data.subscriptionId).maybeSingle(),
    supabase.from("billing_accounts").select("stripe_account_id").eq("organization_id", ctx.org.id).maybeSingle(),
  ])
  if (!sub?.stripe_subscription_id || !acct?.stripe_account_id) return failure("Assinatura ainda não confirmada pelo Stripe.")
  const opts = { stripeAccount: acct.stripe_account_id }
  try {
    const id = sub.stripe_subscription_id
    const updated =
      parsed.data.op === "now"
        ? await stripe.subscriptions.cancel(id, {}, opts)
        : parsed.data.op === "period_end"
          ? await stripe.subscriptions.update(id, { cancel_at_period_end: true }, opts)
          : parsed.data.op === "resume"
            ? await stripe.subscriptions.update(id, { cancel_at_period_end: false }, opts)
            : await stripe.subscriptions.retrieve(id, {}, opts)
    const { error } = await admin.rpc("billing_sync_subscription_by", { p_actor: ctx.user.id, p_account: acct.stripe_account_id, p_data: subscriptionPayload(updated) })
    if (error) throw new Error(error.message)
  } catch (error) {
    logger.error({ err: error }, "stripe: falha ao alterar assinatura")
    return failure("O Stripe não concluiu a alteração. Tente novamente.")
  }
  updateTag(PUBLISHED_SITES_TAG)
  revalidatePath(`/o/${ctx.org.slug}/subscriptions`)
  const messages = { now: "Assinatura cancelada. O site saiu do ar.", period_end: "Cancelamento agendado para o fim do período pago.", resume: "Cancelamento desfeito.", sync: "Dados atualizados do Stripe." }
  return success(undefined, messages[parsed.data.op])
}
