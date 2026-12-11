import { z } from "zod"
import { stripeClient } from "@/lib/billing/stripe"
import { publicEnv, serverEnv } from "@/lib/env"
import { logger } from "@/lib/logger"
import { checkRateLimit } from "@/lib/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * "Quero este site": cria a sessão de pagamento no Stripe (na conta conectada
 * da organização) e leva o cliente para a página de pagamento do Stripe.
 * Nenhum dado de cartão passa por aqui.
 */
export const dynamic = "force-dynamic"

const TOKEN = /^[0-9a-f]{64}$/

const targetSchema = z.object({
  organizationId: z.uuid(),
  prototypeId: z.uuid(),
  leadId: z.uuid().nullable(),
  siteName: z.string(),
  email: z.string().nullable(),
  account: z.string().regex(/^acct_/),
  live: z.boolean(),
  plan: z.object({
    id: z.uuid(),
    name: z.string(),
    description: z.string(),
    amountCents: z.number().int().positive(),
    setupFeeCents: z.number().int().min(0),
    interval: z.enum(["month", "year"]),
    trialDays: z.number().int().min(0).max(30).default(0),
  }),
})

const emailSchema = z.email()

function back(url: string, status: string): Response {
  return Response.redirect(`${url}?assinatura=${status}`, 303)
}

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }): Promise<Response> {
  const { token } = await params
  if (!TOKEN.test(token)) return new Response("Link inválido.", { status: 404 })
  // Só o formulário da própria prévia (mesma origem) abre o pagamento. Vale o
  // endereço configurado e o endereço que recebeu o pedido (ex.: *.vercel.app).
  const allowed = new Set([new URL(request.url).origin, new URL(publicEnv().NEXT_PUBLIC_APP_URL).origin])
  // A prévia usa referrer "no-referrer", então o navegador manda Origin "null";
  // nesse caso vale o Sec-Fetch-Site, que o navegador preenche e a página não controla.
  const origin = request.headers.get("origin")
  const fetchSite = request.headers.get("sec-fetch-site")
  const sameSite = fetchSite === null || fetchSite === "same-origin" || fetchSite === "none"
  const originOk = origin === null || allowed.has(origin) || (origin === "null" && fetchSite === "same-origin")
  if (!sameSite || !originOk) return new Response("Origem não permitida.", { status: 403 })
  const page = `${origin && origin !== "null" ? origin : new URL(request.url).origin}/p/${token}`
  if (!(await checkRateLimit("checkout", token))) return back(page, "limite")

  const stripe = stripeClient()
  const admin = createAdminClient()
  if (!stripe || !admin) return back(page, "indisponivel")

  const { data, error } = await admin.rpc("billing_checkout_target", { p_token: token })
  if (error) {
    logger.error({ err: error }, "checkout: falha ao ler o protótipo")
    return back(page, "erro")
  }
  const target = targetSchema.safeParse(data)
  if (!target.success) return back(page, "indisponivel")
  const t = target.data
  if (t.live) return back(page, "ativa")

  const fee = serverEnv().STRIPE_PLATFORM_FEE_PERCENT
  const trial = t.plan.trialDays
  const metadata = { prototypeId: t.prototypeId, planId: t.plan.id, organizationId: t.organizationId }
  // Com teste grátis a taxa de implantação não entra no checkout (seria cobrada
  // hoje): o webhook a acrescenta na primeira fatura depois do teste.
  const deferredFee: Record<string, string> = trial > 0 && t.plan.setupFeeCents > 0 ? { setupFeeCents: String(t.plan.setupFeeCents) } : {}
  try {
    const session = await stripe.checkout.sessions.create(
      {
        mode: "subscription",
        locale: "pt-BR",
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: "brl",
              unit_amount: t.plan.amountCents,
              recurring: { interval: t.plan.interval },
              product_data: { name: `${t.plan.name} — ${t.siteName}`.slice(0, 250), ...(t.plan.description ? { description: t.plan.description } : {}) },
            },
          },
          // Taxa de implantação: cobrada uma vez, na primeira fatura.
          ...(t.plan.setupFeeCents > 0 && trial === 0
            ? [{ quantity: 1, price_data: { currency: "brl", unit_amount: t.plan.setupFeeCents, product_data: { name: "Implantação do site" } } }]
            : []),
        ],
        ...(t.email && emailSchema.safeParse(t.email).success ? { customer_email: t.email } : {}),
        billing_address_collection: "auto",
        metadata,
        subscription_data: {
          metadata: { ...metadata, ...deferredFee },
          ...(fee > 0 ? { application_fee_percent: fee } : {}),
          // Teste grátis: cartão obrigatório; sem cartão válido no fim, a assinatura é cancelada.
          ...(trial > 0 ? { trial_period_days: trial, trial_settings: { end_behavior: { missing_payment_method: "cancel" as const } } } : {}),
        },
        ...(trial > 0 ? { payment_method_collection: "always" as const } : {}),
        // Depois de pagar: o cliente cria a senha do painel do site.
        success_url: `${new URL(page).origin}/ativar?site=${t.prototypeId}&s={CHECKOUT_SESSION_ID}`,
        cancel_url: `${page}?assinatura=cancelada`,
      },
      { stripeAccount: t.account },
    )
    if (!session.url) return back(page, "erro")
    const { error: saveError } = await admin.rpc("billing_record_checkout", {
      p_org: t.organizationId,
      p_prototype: t.prototypeId,
      p_lead: t.leadId,
      p_plan: t.plan.id,
      p_session: session.id,
      p_amount: t.plan.amountCents,
      p_interval: t.plan.interval,
    })
    // O webhook recria o registro se este falhar; o pagamento segue.
    if (saveError) logger.warn({ err: saveError }, "checkout: sessão criada sem registro local")
    return Response.redirect(session.url, 303)
  } catch (err) {
    logger.error({ err }, "checkout: falha ao criar sessão no Stripe")
    return back(page, "erro")
  }
}

export function GET(): Response {
  return new Response("Use o botão da prévia para assinar.", { status: 405, headers: { allow: "POST" } })
}
