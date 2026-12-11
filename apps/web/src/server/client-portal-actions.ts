"use server"

import { dbErrorMessage, toDbErrorCode } from "@leadstudio/db"
import { applyClientEdits, ClientEditError, parseSiteDocument } from "@leadstudio/site-schema"
import { verifyDomainNow } from "@/lib/domain-check"
import { addVercelDomain, removeVercelDomain } from "@/lib/vercel-domains"
import { revalidatePath, updateTag } from "next/cache"
import { redirect } from "next/navigation"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { getCurrentUser } from "@/lib/auth"
import { logger } from "@/lib/logger"
import { PUBLISHED_SITES_TAG, snapshotDocument } from "@/lib/public-site"
import { checkRateLimit } from "@/lib/rate-limit"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

/**
 * Painel do cliente da agência. A permissão de cada passo é decidida no banco
 * (`invite_site_client` exige admin/gerente; `is_site_client` limita o
 * cliente ao próprio site). A publicação das edições do cliente passa pelo
 * servidor, que monta o documento a partir do site publicado copiando só
 * textos, fotos enviadas e dados de contato (`applyClientEdits`).
 */

async function session() {
  const user = await getCurrentUser()
  if (!user) return { ok: false as const, result: failure("Sua sessão expirou. Entre novamente.", { code: "unauthenticated" }) }
  if (!(await checkRateLimit("mutation", user.id))) return { ok: false as const, result: RATE_LIMITED }
  return { ok: true as const, user, supabase: await createClient() }
}

function dbFailure(error: { code?: string; message?: string; hint?: string | null }, what: string) {
  const code = toDbErrorCode(error)
  if (code === "unknown") logger.error({ err: error }, `falha ao ${what}`)
  return failure(dbErrorMessage(error), { code })
}

const inviteSchema = z.object({
  prototypeId: uuidSchema,
  email: z.email("Informe um e-mail válido.").max(254).transform((v) => v.trim().toLowerCase()),
  name: z.string().max(120).transform((v) => v.trim()),
})

export async function inviteSiteClientAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = parseInput(inviteSchema, input)
  if (!parsed.ok) return parsed.result
  const s = await session()
  if (!s.ok) return s.result
  const { data, error } = await s.supabase.rpc("invite_site_client", {
    p_prototype: parsed.data.prototypeId,
    p_email: parsed.data.email,
    p_name: parsed.data.name,
  })
  if (error) return dbFailure(error, "liberar acesso do cliente")
  return success({ id: data }, "Acesso liberado. Envie o link para o cliente criar a conta.")
}

export async function revokeSiteClientAction(input: unknown): Promise<ActionResult<undefined>> {
  const parsed = parseInput(z.object({ clientId: uuidSchema }), input)
  if (!parsed.ok) return parsed.result
  const s = await session()
  if (!s.ok) return s.result
  const { error } = await s.supabase.rpc("revoke_site_client", { p_client: parsed.data.clientId })
  if (error) return dbFailure(error, "remover acesso do cliente")
  return success(undefined, "Acesso removido.")
}

export async function acceptSiteClientAction(input: unknown): Promise<ActionResult<never>> {
  const parsed = parseInput(z.object({ clientId: uuidSchema }), input)
  if (!parsed.ok) return parsed.result
  const s = await session()
  if (!s.ok) return s.result
  const { data, error } = await s.supabase.rpc("accept_site_client", { p_client: parsed.data.clientId })
  if (error) return dbFailure(error, "aceitar acesso ao site")
  redirect(`/cliente/${data}`)
}

const publishSchema = z.object({
  prototypeId: uuidSchema,
  versionId: uuidSchema,
  document: z.unknown(),
})

export async function clientPublishAction(input: unknown): Promise<ActionResult<{ versionId: string }>> {
  const parsed = parseInput(publishSchema, input)
  if (!parsed.ok) return parsed.result
  const s = await session()
  if (!s.ok) return s.result
  const { prototypeId, versionId } = parsed.data

  // O site publicado é lido com a sessão do cliente: só funciona para quem tem acesso a ele.
  const { data: raw, error } = await s.supabase.rpc("client_site", { p_prototype: prototypeId })
  if (error) return dbFailure(error, "carregar site do cliente")
  const site = z
    .object({ publishedVersionId: z.string().nullable(), document: z.unknown() })
    .safeParse(raw)
  if (!site.success || !site.data.publishedVersionId || !site.data.document) return failure(dbErrorMessage({ hint: "not_published" }))
  if (site.data.publishedVersionId !== versionId) {
    return failure("O site foi atualizado pela agência enquanto você editava. Recarregue a página.", { code: "revision_conflict" })
  }
  const base = snapshotDocument(site.data.document, prototypeId)
  if (!base) return failure("Não foi possível carregar o site. Fale com a agência.")
  const edited = parseSiteDocument(parsed.data.document)
  if (!edited.ok) return failure("Alguma alteração ficou inválida. Confira os textos (tamanho máximo) e tente de novo.")

  const { data: assets } = await s.supabase.from("prototype_assets").select("id").eq("prototype_id", prototypeId).limit(1000)
  const allowed = new Set((assets ?? []).map((a) => a.id))
  let next
  try {
    next = applyClientEdits(base, edited.document, (id) => allowed.has(id))
  } catch (err) {
    if (err instanceof ClientEditError) return failure("Algumas alterações não são permitidas no painel do cliente.")
    logger.error({ err }, "falha ao aplicar edições do cliente")
    return failure("Não foi possível salvar as alterações.")
  }

  const admin = createAdminClient()
  if (!admin) return failure("Publicação indisponível no momento. Fale com a agência.")
  const { data: newVersion, error: pubError } = await admin.rpc("client_publish_site", {
    p_user: s.user.id,
    p_prototype: prototypeId,
    p_version: versionId,
    p_document: JSON.parse(JSON.stringify(next)),
  })
  if (pubError) {
    if (toDbErrorCode(pubError) === "revision_conflict") {
      return failure("O site foi atualizado pela agência enquanto você editava. Recarregue a página.", { code: "revision_conflict" })
    }
    return dbFailure(pubError, "publicar edições do cliente")
  }
  updateTag(PUBLISHED_SITES_TAG)
  return success({ versionId: newVersion }, "Alterações publicadas no site.")
}

const catalogAccessSchema = z.object({ prototypeId: uuidSchema, allow: z.boolean() })

/** O cliente libera (ou fecha) o catálogo do site para a equipe da agência. */
export async function setCatalogAgencyAccessAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(catalogAccessSchema, input)
  if (!parsed.ok) return parsed.result
  const s = await session()
  if (!s.ok) return s.result
  const { error } = await s.supabase.rpc("set_catalog_agency_access", { p_prototype: parsed.data.prototypeId, p_allow: parsed.data.allow })
  if (error) return dbFailure(error, "alterar o acesso ao catálogo")
  return success(undefined, parsed.data.allow ? "A agência agora pode cadastrar produtos e serviços." : "Só você vê e altera o catálogo agora.")
}

const clientDomainSchema = z.object({
  prototypeId: uuidSchema,
  hostname: z
    .string()
    .trim()
    .toLowerCase()
    .transform((v) => v.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, ""))
    .pipe(z.string().regex(/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/, "Informe só o domínio, como www.seunegocio.com.br.")),
})

/** O cliente adiciona o domínio próprio do site (a posse é provada pelo DNS). */
export async function clientAddDomainAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = parseInput(clientDomainSchema, input)
  if (!parsed.ok) return parsed.result
  const s = await session()
  if (!s.ok) return s.result
  const { data, error } = await s.supabase.rpc("client_add_domain", { p_prototype: parsed.data.prototypeId, p_hostname: parsed.data.hostname })
  if (error || !data) return dbFailure(error ?? {}, "adicionar domínio do cliente")
  const vercel = await addVercelDomain(parsed.data.hostname)
  // O domínio pode ter colocado o site no ar (assinatura em dia).
  updateTag(PUBLISHED_SITES_TAG)
  revalidatePath(`/cliente/${parsed.data.prototypeId}`)
  if (vercel && !vercel.ok) return success({ id: data }, "Domínio adicionado. Configure o DNS; se algo faltar, a verificação mostra o que é.")
  return success({ id: data }, "Domínio adicionado. Agora configure o DNS (ou envie as instruções para quem cuida do domínio).")
}

const clientDomainIdSchema = z.object({ prototypeId: uuidSchema, domainId: uuidSchema })

export async function clientRemoveDomainAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(clientDomainIdSchema, input)
  if (!parsed.ok) return parsed.result
  const s = await session()
  if (!s.ok) return s.result
  const { data: existing } = await s.supabase.from("prototype_domains").select("hostname").eq("id", parsed.data.domainId).maybeSingle()
  const { error } = await s.supabase.rpc("client_remove_domain", { p_domain: parsed.data.domainId })
  if (error) return dbFailure(error, "remover domínio do cliente")
  if (existing) await removeVercelDomain(existing.hostname)
  updateTag(PUBLISHED_SITES_TAG)
  revalidatePath(`/cliente/${parsed.data.prototypeId}`)
  return success(undefined, "Domínio removido.")
}

export async function clientCheckDomainAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(clientDomainIdSchema, input)
  if (!parsed.ok) return parsed.result
  const s = await session()
  if (!s.ok) return s.result
  const { error } = await s.supabase.rpc("client_request_domain_check", { p_domain: parsed.data.domainId })
  if (error) return dbFailure(error, "verificar domínio do cliente")
  const verified = await verifyDomainNow(parsed.data.domainId)
  if (verified?.ok) updateTag(PUBLISHED_SITES_TAG)
  revalidatePath(`/cliente/${parsed.data.prototypeId}`)
  if (!verified) return success(undefined, "Verificação pedida. O resultado aparece em até 1 minuto.")
  return verified.ok
    ? success(undefined, "Domínio verificado! O site já responde nesse endereço.")
    : failure(verified.error)
}

const advancedSchema = z.object({ prototypeId: uuidSchema, enable: z.boolean(), acceptedRisk: z.boolean().optional() })

/** Liga (com o aceite dos riscos) ou desliga o editor avançado do cliente. */
export async function setClientAdvancedEditorAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(advancedSchema, input)
  if (!parsed.ok) return parsed.result
  if (parsed.data.enable && parsed.data.acceptedRisk !== true) return failure("Marque que você entende e assume os riscos para continuar.")
  const s = await session()
  if (!s.ok) return s.result
  const { error } = await s.supabase.rpc("set_client_advanced_editor", { p_prototype: parsed.data.prototypeId, p_enable: parsed.data.enable })
  if (error) return dbFailure(error, "alterar editor avançado do cliente")
  revalidatePath(`/cliente/${parsed.data.prototypeId}`)
  return success(undefined, parsed.data.enable ? "Editor avançado liberado." : "Editor avançado desativado.")
}

/** Publica o rascunho do editor avançado (o site no ar passa a ser exatamente o que o cliente montou). */
export async function clientPublishDraftAction(input: unknown): Promise<ActionResult<{ version: number }>> {
  const parsed = parseInput(z.object({ prototypeId: uuidSchema }), input)
  if (!parsed.ok) return parsed.result
  const s = await session()
  if (!s.ok) return s.result
  const { data, error } = await s.supabase.rpc("client_publish_draft", { p_prototype: parsed.data.prototypeId })
  if (error) return dbFailure(error, "publicar rascunho do cliente")
  updateTag(PUBLISHED_SITES_TAG)
  revalidatePath(`/cliente/${parsed.data.prototypeId}`)
  return success({ version: data }, "Alterações publicadas. O site no ar já foi atualizado.")
}
