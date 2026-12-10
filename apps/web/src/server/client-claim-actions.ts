"use server"

import { dbErrorMessage, toDbErrorCode } from "@leadstudio/db"
import { redirect } from "next/navigation"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { CHECKOUT_SESSION, loadClaim } from "@/lib/client-claim"
import { logger } from "@/lib/logger"
import { checkRateLimit } from "@/lib/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import { passwordSchema } from "@/lib/validation"

const claimSchema = z
  .object({
    site: z.uuid(),
    session: z.string().regex(CHECKOUT_SESSION),
    email: z.email("Informe um e-mail válido.").max(254).transform((v) => v.trim().toLowerCase()),
    password: passwordSchema,
    confirm: z.string(),
    allowCatalog: z.boolean().default(false),
  })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "As senhas não conferem." })

/**
 * Cria a conta do cliente logo após o pagamento e libera o painel do site.
 * - Conta nova: criada pelo servidor (o pagamento concluído no Stripe é a
 *   prova de que é o comprador) e já entra no painel do cliente.
 * - E-mail que já tem conta: nada é alterado nela (sem trocar senha); o acesso
 *   fica pendente até a pessoa entrar com a senha que já tem.
 * Nunca dá acesso ao painel da agência: o cliente não vira membro da
 * organização, e e-mails da equipe são recusados.
 */
export async function claimSiteAccessAction(input: unknown): Promise<ActionResult<{ existing: true }>> {
  const parsed = parseInput(claimSchema, input)
  if (!parsed.ok) return parsed.result
  const { site, session, email, password } = parsed.data
  if (!(await checkRateLimit("signUp", `claim:${session}`))) return RATE_LIMITED

  const claim = await loadClaim(site, session)
  if (!claim) return failure("Não encontramos um pagamento concluído para este link. Se acabou de pagar, aguarde um minuto e recarregue a página.")
  if (claim.claimed) return failure("O acesso deste pagamento já foi criado. Entre com o e-mail e a senha cadastrados.", { code: "invitation_used" })
  const admin = createAdminClient()
  if (!admin) return failure("Cadastro indisponível no momento. Fale com a agência.")

  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: claim.name ?? "" },
  })
  const existing = created.error?.code === "email_exists" || created.error?.code === "user_already_exists"
  if (created.error?.code === "weak_password") return failure("Senha fraca. Use ao menos 12 caracteres, com maiúscula, minúscula e número.")
  if (created.error && !existing) {
    logger.error({ code: created.error.code }, "ativação: falha ao criar conta")
    return failure("Não foi possível criar a conta. Tente novamente.")
  }
  const userId = existing ? null : created.data.user?.id ?? null

  const { data: prototypeId, error } = await admin.rpc("client_claim_checkout", {
    p_prototype: site,
    p_session: session,
    p_email: email,
    p_name: claim.name ?? "",
    p_user: userId,
    p_allow_catalog: parsed.data.allowCatalog,
  })
  if (error) {
    // Conta recém-criada sem acesso (ex.: e-mail da equipe): desfaz a criação.
    if (userId) await admin.auth.admin.deleteUser(userId)
    const code = toDbErrorCode(error)
    if (code === "unknown") logger.error({ err: error }, "ativação: falha ao liberar acesso")
    return failure(dbErrorMessage(error), { code })
  }

  if (existing) return success({ existing: true }, "Este e-mail já tem uma conta. Entre com a senha dela para abrir o painel do seu site.")

  const supabase = await createClient()
  const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
  if (signInError) redirect(`/login?next=${encodeURIComponent("/cliente")}`)
  redirect(`/cliente/${prototypeId}`)
}
