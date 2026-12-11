"use server"

import { dbErrorMessage, toDbErrorCode } from "@leadstudio/db"
import { verifyDomainNow } from "@/lib/domain-check"
import { addVercelDomain, removeVercelDomain } from "@/lib/vercel-domains"
import { revalidatePath, updateTag } from "next/cache"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction } from "@/lib/auth"
import { checkRateLimit } from "@/lib/rate-limit"
import { PUBLISHED_SITES_TAG } from "@/lib/public-site"
import { publicSiteUrl } from "@/lib/site-host"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

const FORBIDDEN = failure("Você não tem permissão para esta ação.", { code: "forbidden" })

type Ctx = NonNullable<Awaited<ReturnType<typeof authorizeOrgAction>>>

async function authorize(orgId: string): Promise<{ ok: false; error: ActionResult<never> } | { ok: true; ctx: Ctx }> {
  const ctx = await authorizeOrgAction(orgId, "prototypes.publish")
  if (!ctx) return { ok: false, error: FORBIDDEN }
  if (!(await checkRateLimit("mutation", ctx.user.id))) return { ok: false, error: RATE_LIMITED }
  return { ok: true, ctx }
}

const publishSchema = z.object({
  orgId: uuidSchema,
  prototypeId: uuidSchema,
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$/, "Use de 3 a 40 letras minúsculas, números ou hífen."),
})

/** Publica (ou republica) a versão atual do rascunho no endereço informado. */
export async function publishSiteAction(input: unknown): Promise<ActionResult<{ url: string | null; version: number }>> {
  const parsed = parseInput(publishSchema, input)
  if (!parsed.ok) return parsed.result
  const auth = await authorize(parsed.data.orgId)
  if (!auth.ok) return auth.error
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("publish_prototype", { p_prototype: parsed.data.prototypeId, p_slug: parsed.data.slug })
  const row = data?.[0]
  if (error || !row) {
    const code = toDbErrorCode(error)
    if (code === "slug_taken") return failure("Este endereço já é usado por outro site.", { code, fieldErrors: { slug: "Endereço em uso." } })
    return failure(dbErrorMessage(error), { code })
  }
  const { data: domains } = await supabase
    .from("prototype_domains")
    .select("hostname")
    .eq("prototype_id", parsed.data.prototypeId)
    .eq("status", "active")
    .limit(1)
  // O site no ar muda na hora (sem esperar o cache das páginas publicadas).
  updateTag(PUBLISHED_SITES_TAG)
  revalidatePath(`/o/${auth.ctx.org.slug}/prototypes/${parsed.data.prototypeId}`)
  revalidatePath(`/o/${auth.ctx.org.slug}/prototypes`)
  return success(
    { url: publicSiteUrl({ slug: row.site_slug, primaryHost: domains?.[0]?.hostname ?? null }), version: row.version_number },
    `Site publicado (versão ${row.version_number}).`,
  )
}

const prototypeSchema = z.object({ orgId: uuidSchema, prototypeId: uuidSchema })

export async function unpublishSiteAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(prototypeSchema, input)
  if (!parsed.ok) return parsed.result
  const auth = await authorize(parsed.data.orgId)
  if (!auth.ok) return auth.error
  const supabase = await createClient()
  const { error } = await supabase.rpc("unpublish_prototype", { p_prototype: parsed.data.prototypeId })
  if (error) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })
  // O site no ar muda na hora (sem esperar o cache das páginas publicadas).
  updateTag(PUBLISHED_SITES_TAG)
  revalidatePath(`/o/${auth.ctx.org.slug}/prototypes/${parsed.data.prototypeId}`)
  revalidatePath(`/o/${auth.ctx.org.slug}/prototypes`)
  return success(undefined, "Site fora do ar. O endereço continua reservado para republicar.")
}

const domainSchema = z.object({
  orgId: uuidSchema,
  prototypeId: uuidSchema,
  hostname: z
    .string()
    .trim()
    .toLowerCase()
    .transform((v) => v.replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/\.$/, ""))
    .pipe(z.string().regex(/^([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/, "Informe só o domínio, como www.seucliente.com.br.")),
})

export async function addDomainAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = parseInput(domainSchema, input)
  if (!parsed.ok) return parsed.result
  const auth = await authorize(parsed.data.orgId)
  if (!auth.ok) return auth.error
  const supabase = await createClient()
  const { data, error } = await supabase.rpc("add_prototype_domain", { p_prototype: parsed.data.prototypeId, p_hostname: parsed.data.hostname })
  const row = data?.[0]
  if (error || !row) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })
  const vercel = await addVercelDomain(parsed.data.hostname)
  revalidatePath(`/o/${auth.ctx.org.slug}/prototypes/${parsed.data.prototypeId}`)
  if (vercel && !vercel.ok) return success({ id: row.domain_id }, `Domínio adicionado, mas não foi cadastrado na Vercel: ${vercel.error} Ao clicar em verificar, o sistema tenta de novo.`)
  return success({ id: row.domain_id }, vercel ? "Domínio adicionado e cadastrado na Vercel. Configure o DNS e clique em verificar." : "Domínio adicionado. Configure o DNS e clique em verificar.")
}

const domainIdSchema = z.object({ orgId: uuidSchema, prototypeId: uuidSchema, domainId: uuidSchema })

export async function removeDomainAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(domainIdSchema, input)
  if (!parsed.ok) return parsed.result
  const auth = await authorize(parsed.data.orgId)
  if (!auth.ok) return auth.error
  const supabase = await createClient()
  const { data: existing } = await supabase.from("prototype_domains").select("hostname").eq("id", parsed.data.domainId).maybeSingle()
  const { error } = await supabase.rpc("remove_prototype_domain", { p_domain: parsed.data.domainId })
  if (error) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })
  if (existing) await removeVercelDomain(existing.hostname)
  // O site no ar muda na hora (sem esperar o cache das páginas publicadas).
  updateTag(PUBLISHED_SITES_TAG)
  revalidatePath(`/o/${auth.ctx.org.slug}/prototypes/${parsed.data.prototypeId}`)
  return success(undefined, "Domínio removido.")
}

/** Autoriza pela RPC e consulta o DNS na hora (o worker repete a checagem depois). */
export async function checkDomainAction(input: unknown): Promise<ActionResult> {
  const parsed = parseInput(domainIdSchema, input)
  if (!parsed.ok) return parsed.result
  const auth = await authorize(parsed.data.orgId)
  if (!auth.ok) return auth.error
  const supabase = await createClient()
  const { error } = await supabase.rpc("request_domain_check", { p_domain: parsed.data.domainId })
  if (error) return failure(dbErrorMessage(error), { code: toDbErrorCode(error) })
  const verified = await verifyDomainNow(parsed.data.domainId)
  if (verified?.ok) updateTag(PUBLISHED_SITES_TAG)
  revalidatePath(`/o/${auth.ctx.org.slug}/prototypes/${parsed.data.prototypeId}`)
  if (!verified) return success(undefined, "Verificação pedida. O resultado aparece em até 1 minuto.")
  return verified.ok
    ? success(undefined, "Domínio verificado! O site já responde nesse endereço.")
    : failure(verified.error)
}
