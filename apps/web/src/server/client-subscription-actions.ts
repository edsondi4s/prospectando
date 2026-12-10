"use server"

import { revalidatePath, updateTag } from "next/cache"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { getCurrentUser } from "@/lib/auth"
import { stripeClient } from "@/lib/billing/stripe"
import { subscriptionPayload } from "@/lib/billing/stripe-map"
import { logger } from "@/lib/logger"
import { PUBLISHED_SITES_TAG } from "@/lib/public-site"
import { checkRateLimit } from "@/lib/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

const schema = z.object({
  prototypeId: uuidSchema,
  /** period_end = cancela no fim do período já pago; resume = desfaz o pedido. */
  op: z.enum(["period_end", "resume"]),
})

/**
 * Cliente cancela (ou desiste de cancelar) a assinatura do próprio site.
 * `client_subscription` confirma no banco que ele é cliente daquele site; a
 * alteração é feita no Stripe, na conta conectada da agência, e sincronizada
 * dizendo que foi o cliente (a agência recebe a notificação).
 */
export async function clientSubscriptionAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(schema, input)
  if (!parsed.ok) return parsed.result
  const user = await getCurrentUser()
  if (!user) return failure("Sua sessão expirou. Entre novamente.", { code: "unauthenticated" })
  if (!(await checkRateLimit("mutation", user.id))) return RATE_LIMITED

  const supabase = await createClient()
  const { data: info, error } = await supabase.rpc("client_subscription", { p_prototype: parsed.data.prototypeId })
  const subId = z.object({ id: uuidSchema }).safeParse(info)
  if (error || !subId.success) return failure("Assinatura não encontrada.", { code: "not_found" })

  const stripe = stripeClient()
  const admin = createAdminClient()
  if (!stripe || !admin) return failure("Pagamentos indisponíveis no momento. Fale com a agência.", { code: "not_configured" })

  const { data: sub } = await admin
    .from("subscriptions")
    .select("organization_id, prototype_id, status, stripe_subscription_id")
    .eq("id", subId.data.id)
    .maybeSingle()
  if (!sub?.stripe_subscription_id || sub.prototype_id !== parsed.data.prototypeId) return failure("Assinatura não encontrada.", { code: "not_found" })
  if (sub.status === "canceled" || sub.status === "incomplete_expired") return failure("Esta assinatura já foi encerrada.")
  const { data: acct } = await admin.from("billing_accounts").select("stripe_account_id").eq("organization_id", sub.organization_id).maybeSingle()
  if (!acct?.stripe_account_id) return failure("Pagamentos indisponíveis no momento. Fale com a agência.")

  try {
    const updated = await stripe.subscriptions.update(
      sub.stripe_subscription_id,
      { cancel_at_period_end: parsed.data.op === "period_end" },
      { stripeAccount: acct.stripe_account_id },
    )
    const { error: syncError } = await admin.rpc("billing_sync_subscription_by", {
      p_actor: user.id,
      p_account: acct.stripe_account_id,
      p_data: subscriptionPayload(updated),
    })
    if (syncError) throw new Error(syncError.message)
  } catch (err) {
    logger.error({ err }, "stripe: falha ao alterar assinatura pelo cliente")
    return failure("Não foi possível concluir agora. Tente novamente em instantes.")
  }
  updateTag(PUBLISHED_SITES_TAG)
  revalidatePath(`/cliente/${parsed.data.prototypeId}`)
  return success(
    undefined,
    parsed.data.op === "period_end"
      ? "Cancelamento agendado. O site continua no ar até o fim do período já pago."
      : "Pronto! Sua assinatura continua ativa.",
  )
}
