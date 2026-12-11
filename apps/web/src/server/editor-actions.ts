"use server"

import { MediaError, type PhotoHit, type StockSource, type VideoHit } from "@leadstudio/ai/media"
import { dbErrorMessage, toDbErrorCode } from "@leadstudio/db"
import {
  ASSET_PATH,
  auditSiteDocument,
  customScriptInputSchema,
  INTEGRATION_PROVIDERS,
  SEARCHABLE_STOCK_PROVIDERS,
  parseSiteDocument,
  siteSettingsSchema,
  validIntegrationId,
  type StockImage,
} from "@leadstudio/site-schema"
import { revalidatePath, updateTag } from "next/cache"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { authorizeOrgAction } from "@/lib/auth"
import { logger } from "@/lib/logger"
import { PUBLISHED_SITES_TAG } from "@/lib/public-site"
import { checkRateLimit } from "@/lib/rate-limit"
import { sourceFor, webStockSources } from "@/lib/stock-media"
import type { StockChoice, StockHit } from "@/lib/stock-types"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

/**
 * Ações do editor de sites. Toda entrada é validada aqui (o documento inteiro
 * passa pelo schema do site) e de novo no banco (RPCs com RBAC, auditoria e
 * controle de revisão). Pixels são só IDs; scripts nascem desativados e só
 * Admin ativa (ADR-010). Nada disso é executado no painel ou no editor.
 */

const FORBIDDEN = failure("Você não tem permissão para esta ação.", { code: "forbidden" })
const NOT_FOUND = failure("Site não encontrado.", { code: "not_found" })

type Permission = Parameters<typeof authorizeOrgAction>[1]

async function guard(orgId: string, permission: Permission, prototypeId?: string) {
  const ctx = await authorizeOrgAction(orgId, permission)
  if (!ctx) return CLIENT_PERMISSIONS.has(permission) ? clientGuard(orgId, permission, prototypeId) : { ok: false as const, result: FORBIDDEN }
  if (!(await checkRateLimit("mutation", ctx.user.id))) return { ok: false as const, result: RATE_LIMITED }
  const supabase = await createClient()
  if (prototypeId) {
    const { data } = await supabase
      .from("prototypes")
      .select("id")
      .eq("organization_id", orgId)
      .eq("id", prototypeId)
      .is("deleted_at", null)
      .maybeSingle()
    if (!data) return { ok: false as const, result: NOT_FOUND }
  }
  return { ok: true as const, slug: ctx.org.slug as string | null, supabase }
}

/** O que o cliente do site pode fazer no próprio site (o banco confere de novo em cada RPC). */
const CLIENT_PERMISSIONS = new Set<Permission>(["prototypes.edit", "integrations.site", "scripts.manage", "scripts.approve"])

/**
 * Cliente do site: pixels em qualquer caso; editor e scripts só com o editor
 * avançado liberado (aceite dos riscos registrado).
 */
async function clientGuard(orgId: string, permission: Permission, prototypeId?: string) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false as const, result: FORBIDDEN }
  let allowed = false
  if (permission === "integrations.site") {
    if (!prototypeId) return { ok: false as const, result: FORBIDDEN }
    const { data } = await supabase.rpc("client_site", { p_prototype: prototypeId })
    allowed = z.object({ organizationId: z.literal(orgId) }).safeParse(data).success
  } else {
    const { data } = await supabase.rpc("client_advanced_editor_ok", { p_org: orgId, p_prototype: prototypeId ?? null })
    allowed = data === true
  }
  if (!allowed) return { ok: false as const, result: FORBIDDEN }
  if (!(await checkRateLimit("mutation", user.id))) return { ok: false as const, result: RATE_LIMITED }
  return { ok: true as const, slug: null as string | null, supabase }
}

function revalidate(slug: string | null, prototypeId: string) {
  if (!slug) {
    revalidatePath(`/cliente/${prototypeId}`)
    return
  }
  revalidatePath(`/o/${slug}/prototypes/${prototypeId}`)
  revalidatePath(`/o/${slug}/prototypes/${prototypeId}/edit`)
}

// --- Rascunho -------------------------------------------------------------------------

/** Documento serializado: limite generoso (o banco recusa acima de 4 MB). */
const MAX_DOCUMENT_CHARS = 2_000_000

const saveSchema = z.object({
  orgId: uuidSchema,
  prototypeId: uuidSchema,
  revision: z.number().int().min(0).max(1_000_000_000),
  document: z.unknown(),
  settings: z.unknown().optional(),
})

export async function saveDraftAction(input: unknown): Promise<ActionResult<{ revision: number; score: number }>> {
  const parsed = parseInput(saveSchema, input)
  if (!parsed.ok) return parsed.result
  const { orgId, prototypeId, revision } = parsed.data
  if (JSON.stringify(parsed.data.document ?? null).length > MAX_DOCUMENT_CHARS) {
    return failure("O site ficou grande demais para salvar. Remova páginas ou seções.", { code: "too_large" })
  }
  const doc = parseSiteDocument(parsed.data.document)
  if (!doc.ok) {
    logger.info({ issues: doc.issues.slice(0, 5) }, "rascunho do editor recusado pelo schema")
    return failure(`Conteúdo inválido: ${doc.issues[0]?.message ?? "formato inesperado"}.`, { code: "invalid_document" })
  }
  let settings: z.infer<typeof siteSettingsSchema> | undefined
  if (parsed.data.settings !== undefined) {
    const s = siteSettingsSchema.safeParse(parsed.data.settings)
    if (!s.success) return failure("Configurações do site inválidas.", { code: "invalid_settings" })
    settings = s.data
  }

  const g = await guard(orgId, "prototypes.edit", prototypeId)
  if (!g.ok) return g.result
  const { data, error } = await g.supabase.rpc("save_prototype_draft", {
    p_prototype: prototypeId,
    p_revision: revision,
    p_document: JSON.parse(JSON.stringify(doc.document)) as never,
    ...(settings ? { p_settings: settings as never } : {}),
  })
  if (error) {
    const code = toDbErrorCode(error)
    return failure(dbErrorMessage(error), { code: code === "revision_conflict" ? "conflict" : code })
  }
  revalidate(g.slug, prototypeId)
  return success({ revision: data, score: auditSiteDocument(doc.document).score })
}

const protoRefSchema = z.object({ orgId: uuidSchema, prototypeId: uuidSchema })

export async function createVersionAction(input: unknown): Promise<ActionResult<{ number: number }>> {
  const parsed = parseInput(protoRefSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "prototypes.edit", parsed.data.prototypeId)
  if (!g.ok) return g.result
  const { data, error } = await g.supabase.rpc("create_prototype_version", { p_prototype: parsed.data.prototypeId })
  if (error) return failure(dbErrorMessage(error))
  revalidate(g.slug, parsed.data.prototypeId)
  return success({ number: data }, `Versão ${String(data)} criada.`)
}

// --- Imagens --------------------------------------------------------------------------

const searchSchema = z.object({
  orgId: uuidSchema,
  query: z.string().trim().min(2, "Digite ao menos 2 letras.").max(80),
  /** Banco escolhido na tela (vazio = o primeiro configurado). */
  provider: z.enum(SEARCHABLE_STOCK_PROVIDERS).optional(),
})

const pickSchema = z.object({
  orgId: uuidSchema,
  provider: z.enum(SEARCHABLE_STOCK_PROVIDERS),
  id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
})

/** Só o que a tela de escolha precisa (a mídia final é montada no servidor ao escolher). */
const toHit = (h: PhotoHit | VideoHit): StockHit => ({
  provider: h.provider,
  id: h.id,
  preview: h.preview,
  width: h.width,
  height: h.height,
  creditName: h.creditName,
  ...("previewVideo" in h && h.previewVideo ? { previewVideo: h.previewVideo } : {}),
})

const choices = (sources: StockSource[]): StockChoice[] => sources.map((s) => ({ provider: s.provider, label: s.label }))

function mediaFailure(err: unknown, what: "fotos" | "vídeos", label: string) {
  logger.warn({ err, provider: label }, `banco de ${what}: falha`)
  if (err instanceof MediaError && err.code === "rate_limited") return failure(`Limite do ${label} atingido. Tente em alguns minutos ou escolha outro banco.`)
  if (err instanceof MediaError && err.code === "auth") return failure(`O ${label} recusou a chave configurada no servidor. Escolha outro banco.`)
  if (err instanceof MediaError && err.code === "not_found") return failure("Mídia não encontrada. Busque de novo.")
  return failure(`${label} indisponível no momento. Tente novamente ou escolha outro banco.`)
}

/** Busca no banco de fotos licenciado (chaves só no servidor). */
export async function searchStockPhotosAction(input: unknown): Promise<ActionResult<{ provider: string; providers: StockChoice[]; hits: StockHit[] }>> {
  const parsed = parseInput(searchSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "prototypes.edit")
  if (!g.ok) return g.result
  const sources = webStockSources()
  const source = sourceFor(sources, parsed.data.provider)
  if (!source) {
    return failure("Nenhum banco de fotos configurado no servidor (UNSPLASH_ACCESS_KEY). Envie suas próprias imagens.", { code: "not_configured" })
  }
  try {
    const photos = await source.searchPhotos(parsed.data.query, { perPage: 15, locale: "pt-BR" })
    return success({ provider: source.provider, providers: choices(sources), hits: photos.map(toHit) })
  } catch (err) {
    return mediaFailure(err, "fotos", source.label)
  }
}

/**
 * Foto escolhida: refeita no servidor pelo id (nunca se confia em URL vinda
 * do navegador). Unsplash recebe o aviso de download.
 */
export async function pickStockPhotoAction(input: unknown): Promise<ActionResult<{ photo: StockImage }>> {
  const parsed = parseInput(pickSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "prototypes.edit")
  if (!g.ok) return g.result
  const source = webStockSources(30_000).find((s) => s.provider === parsed.data.provider)
  if (!source) return failure("Este banco de fotos não está configurado no servidor.", { code: "not_configured" })
  try {
    return success({ photo: await source.pickPhoto(parsed.data.id, { orgId: parsed.data.orgId }) })
  } catch (err) {
    return mediaFailure(err, "fotos", source.label)
  }
}

const registerSchema = z.object({
  orgId: uuidSchema,
  prototypeId: uuidSchema,
  path: z.string().regex(ASSET_PATH),
  width: z.number().int().min(1).max(10_000),
  height: z.number().int().min(1).max(10_000),
})

/**
 * Registra a imagem que o navegador acabou de enviar ao Storage (a política
 * do bucket já limita quem escreve no caminho). Tipo e tamanho vêm do objeto.
 */
export async function registerAssetAction(input: unknown): Promise<ActionResult<{ assetId: string }>> {
  const parsed = parseInput(registerSchema, input)
  if (!parsed.ok) return parsed.result
  const { orgId, prototypeId, path } = parsed.data
  if (!path.startsWith(`org/${orgId}/prototypes/${prototypeId}/`)) return failure("Caminho de imagem inválido.")
  const g = await guard(orgId, "prototypes.edit", prototypeId)
  if (!g.ok) return g.result
  const { data, error } = await g.supabase.rpc("register_prototype_asset", { p_path: path, p_width: parsed.data.width, p_height: parsed.data.height })
  if (error) return failure(dbErrorMessage(error))
  return success({ assetId: data })
}

// --- Pixels e scripts -----------------------------------------------------------------

const integrationSchema = z.object({
  orgId: uuidSchema,
  prototypeId: uuidSchema,
  provider: z.enum(INTEGRATION_PROVIDERS),
  id: z.string().trim().max(40).nullable(),
  enabled: z.boolean().default(true),
})

export async function setIntegrationAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(integrationSchema, input)
  if (!parsed.ok) return parsed.result
  const { orgId, prototypeId, provider, enabled } = parsed.data
  const id = parsed.data.id ? parsed.data.id : null
  if (id && !validIntegrationId(provider, id)) {
    return failure("Identificador inválido para este provedor.", { fieldErrors: { id: "Confira o formato do ID." } })
  }
  const g = await guard(orgId, "integrations.site", prototypeId)
  if (!g.ok) return g.result
  const { error } = await g.supabase.rpc("set_prototype_integration", { p_prototype: prototypeId, p_provider: provider, p_id: id, p_enabled: enabled })
  if (error) return failure(dbErrorMessage(error))
  revalidate(g.slug, prototypeId)
  // Pixels e scripts aparecem no site no ar sem esperar o cache.
  updateTag(PUBLISHED_SITES_TAG)
  return success(null, id ? "Integração salva." : "Integração removida.")
}

const scriptSchema = z.object({
  orgId: uuidSchema,
  prototypeId: uuidSchema,
  scriptId: uuidSchema.nullable(),
  values: customScriptInputSchema,
})

export async function saveScriptAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = parseInput(scriptSchema, input)
  if (!parsed.ok) return parsed.result
  const { orgId, prototypeId, scriptId, values } = parsed.data
  const g = await guard(orgId, "scripts.manage", prototypeId)
  if (!g.ok) return g.result
  const { data, error } = await g.supabase.rpc("save_prototype_script", {
    p_prototype: prototypeId,
    p_script: scriptId,
    p_name: values.name,
    p_placement: values.placement,
    p_content: values.content,
    p_origins: values.allowedOrigins,
  })
  if (error) return failure(dbErrorMessage(error))
  revalidate(g.slug, prototypeId)
  // Pixels e scripts aparecem no site no ar sem esperar o cache.
  updateTag(PUBLISHED_SITES_TAG)
  return success({ id: data }, "Script salvo. Ele fica desativado até um administrador aprovar.")
}

const scriptRefSchema = z.object({ orgId: uuidSchema, prototypeId: uuidSchema, scriptId: uuidSchema })

export async function setScriptEnabledAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(scriptRefSchema.extend({ enabled: z.boolean() }), input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "scripts.approve", parsed.data.prototypeId)
  if (!g.ok) return g.result
  const { error } = await g.supabase.rpc("set_prototype_script_enabled", { p_script: parsed.data.scriptId, p_enabled: parsed.data.enabled })
  if (error) return failure(dbErrorMessage(error))
  revalidate(g.slug, parsed.data.prototypeId)
  // Pixels e scripts aparecem no site no ar sem esperar o cache.
  updateTag(PUBLISHED_SITES_TAG)
  return success(null, parsed.data.enabled ? "Script aprovado." : "Script desativado.")
}

export async function deleteScriptAction(input: unknown): Promise<ActionResult<null>> {
  const parsed = parseInput(scriptRefSchema, input)
  if (!parsed.ok) return parsed.result
  const g = await guard(parsed.data.orgId, "scripts.manage", parsed.data.prototypeId)
  if (!g.ok) return g.result
  const { error } = await g.supabase.rpc("delete_prototype_script", { p_script: parsed.data.scriptId })
  if (error) return failure(dbErrorMessage(error))
  revalidate(g.slug, parsed.data.prototypeId)
  // Pixels e scripts aparecem no site no ar sem esperar o cache.
  updateTag(PUBLISHED_SITES_TAG)
  return success(null, "Script excluído.")
}
