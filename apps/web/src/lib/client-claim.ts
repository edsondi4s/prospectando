import "server-only"

import { z } from "zod"
import { stripeClient } from "@/lib/billing/stripe"
import { logger } from "@/lib/logger"
import { createAdminClient } from "@/lib/supabase/admin"

export const CHECKOUT_SESSION = /^cs_(test|live)_[A-Za-z0-9]{10,200}$/

const infoSchema = z.object({
  prototypeId: z.string(),
  organizationId: z.string(),
  siteName: z.string(),
  agencyName: z.string(),
  stripeAccount: z.string().nullable(),
  claimed: z.boolean(),
})

export type ClaimInfo = z.infer<typeof infoSchema> & { email: string | null; name: string | null }

/**
 * Pagamento que dá direito ao acesso de cliente: a sessão precisa estar
 * concluída no Stripe, na conta conectada da agência dona do site, e ter sido
 * criada para este site (metadados gravados pelo nosso checkout). Devolve o e-mail e o nome que o cliente informou no pagamento.
 */
export async function loadClaim(prototypeId: string, session: string): Promise<ClaimInfo | null> {
  if (!CHECKOUT_SESSION.test(session) || !z.uuid().safeParse(prototypeId).success) return null
  const admin = createAdminClient()
  const stripe = stripeClient()
  if (!admin || !stripe) return null
  const { data, error } = await admin.rpc("client_claim_info", { p_prototype: prototypeId, p_session: session })
  if (error) {
    logger.error({ err: error }, "ativação: falha ao ler a sessão")
    return null
  }
  const info = infoSchema.safeParse(data)
  if (!info.success || !info.data.stripeAccount) return null
  try {
    const s = await stripe.checkout.sessions.retrieve(session, {}, { stripeAccount: info.data.stripeAccount })
    if (s.status !== "complete" || s.metadata?.prototypeId !== info.data.prototypeId) return null
    return { ...info.data, email: s.customer_details?.email ?? s.customer_email ?? null, name: s.customer_details?.name ?? null }
  } catch (err) {
    logger.warn({ err }, "ativação: sessão não encontrada no Stripe")
    return null
  }
}
