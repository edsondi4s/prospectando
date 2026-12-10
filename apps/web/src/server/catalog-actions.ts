"use server"

import { dbErrorMessage, toDbErrorCode } from "@leadstudio/db"
import { ASSET_PATH } from "@leadstudio/site-schema"
import { updateTag } from "next/cache"
import { z } from "zod"
import { failure, parseInput, RATE_LIMITED, success, type ActionResult } from "@/lib/action"
import { getCurrentUser } from "@/lib/auth"
import { logger } from "@/lib/logger"
import { PUBLISHED_SITES_TAG } from "@/lib/public-site"
import { checkRateLimit } from "@/lib/rate-limit"
import { createClient } from "@/lib/supabase/server"
import { uuidSchema } from "@/lib/validation"

/**
 * Cadastro do catálogo do site (equipe e, no painel do cliente, o próprio
 * cliente). Quem pode alterar cada site é decidido no banco (RPCs com
 * `app.can_edit_site_content`); aqui só validamos a entrada e a sessão.
 * Os sites publicados leem o catálogo na hora, então não há nova publicação.
 */

async function session() {
  const user = await getCurrentUser()
  if (!user) return { ok: false as const, result: failure("Sua sessão expirou. Entre novamente.", { code: "unauthenticated" }) }
  if (!(await checkRateLimit("mutation", user.id))) return { ok: false as const, result: RATE_LIMITED }
  return { ok: true as const, supabase: await createClient() }
}

function dbFailure(error: { code?: string; message?: string; hint?: string | null }, what: string) {
  const code = toDbErrorCode(error)
  if (code === "unknown") logger.error({ err: error }, `falha ao ${what}`)
  return failure(dbErrorMessage(error), { code })
}

const text = (max: number) => z.string().max(max).transform((v) => v.trim())

const itemSchema = z.object({
  prototypeId: uuidSchema,
  itemId: uuidSchema.nullable(),
  name: text(80).pipe(z.string().min(1, "Informe o nome.")),
  category: text(40),
  summary: text(200).pipe(z.string().min(1, "Escreva um resumo curto.")),
  description: z.string().max(2000).transform((v) => v.replace(/\r\n/g, "\n").trim()),
  price: text(40),
  imageAssetId: uuidSchema.nullable(),
  visible: z.boolean(),
})

export async function saveCatalogItemAction(input: unknown): Promise<ActionResult<{ id: string }>> {
  const parsed = parseInput(itemSchema, input)
  if (!parsed.ok) return parsed.result
  const s = await session()
  if (!s.ok) return s.result
  const d = parsed.data
  const { data, error } = await s.supabase.rpc("save_catalog_item", {
    p_prototype: d.prototypeId,
    p_item: d.itemId,
    p_name: d.name,
    p_category: d.category,
    p_summary: d.summary,
    p_description: d.description,
    p_price: d.price,
    p_image_asset: d.imageAssetId,
    p_visible: d.visible,
  })
  if (error) return dbFailure(error, "salvar item do catálogo")
  updateTag(PUBLISHED_SITES_TAG)
  return success({ id: data }, d.itemId ? "Item atualizado." : "Item adicionado.")
}

const deleteSchema = z.object({ itemId: uuidSchema })

export async function deleteCatalogItemAction(input: unknown): Promise<ActionResult<undefined>> {
  const parsed = parseInput(deleteSchema, input)
  if (!parsed.ok) return parsed.result
  const s = await session()
  if (!s.ok) return s.result
  const { error } = await s.supabase.rpc("delete_catalog_item", { p_item: parsed.data.itemId })
  if (error) return dbFailure(error, "excluir item do catálogo")
  updateTag(PUBLISHED_SITES_TAG)
  return success(undefined, "Item excluído.")
}

const reorderSchema = z.object({ prototypeId: uuidSchema, ids: z.array(uuidSchema).max(100) })

export async function reorderCatalogItemsAction(input: unknown): Promise<ActionResult<undefined>> {
  const parsed = parseInput(reorderSchema, input)
  if (!parsed.ok) return parsed.result
  const s = await session()
  if (!s.ok) return s.result
  const { error } = await s.supabase.rpc("reorder_catalog_items", { p_prototype: parsed.data.prototypeId, p_ids: parsed.data.ids })
  if (error) return dbFailure(error, "ordenar o catálogo")
  updateTag(PUBLISHED_SITES_TAG)
  return success(undefined)
}

const photoSchema = z.object({
  orgId: uuidSchema,
  prototypeId: uuidSchema,
  path: z.string().regex(ASSET_PATH),
  width: z.number().int().min(1).max(10_000),
  height: z.number().int().min(1).max(10_000),
})

/** Registra a foto que o navegador acabou de enviar ao Storage (a política do bucket limita quem escreve). */
export async function registerCatalogPhotoAction(input: unknown): Promise<ActionResult<{ assetId: string }>> {
  const parsed = parseInput(photoSchema, input)
  if (!parsed.ok) return parsed.result
  const { orgId, prototypeId, path } = parsed.data
  if (!path.startsWith(`org/${orgId}/prototypes/${prototypeId}/`)) return failure("Caminho de imagem inválido.")
  const s = await session()
  if (!s.ok) return s.result
  const { data, error } = await s.supabase.rpc("register_prototype_asset", { p_path: path, p_width: parsed.data.width, p_height: parsed.data.height })
  if (error) return dbFailure(error, "registrar foto do catálogo")
  return success({ assetId: data })
}
