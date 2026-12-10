import "server-only"

import type { Database } from "@leadstudio/db"
import type { CatalogEntry } from "@leadstudio/site-schema"
import type { SupabaseClient } from "@supabase/supabase-js"
import { logger } from "./logger"

/** Item do catálogo como aparece no formulário de cadastro. */
export interface CatalogRow {
  id: string
  name: string
  category: string
  summary: string
  description: string
  price: string
  visible: boolean
  image: { assetId: string; path: string; width: number; height: number } | null
}

/** Itens do site (todos, inclusive ocultos), na ordem do catálogo. A leitura respeita o RLS de quem pede. */
export async function loadCatalog(supabase: SupabaseClient<Database>, prototypeId: string): Promise<CatalogRow[]> {
  const { data, error } = await supabase
    .from("catalog_items")
    .select("id, name, category, summary, description, price, visible, image_asset_id")
    .eq("prototype_id", prototypeId)
    .order("position")
    .order("created_at")
    .limit(100)
  if (error) {
    logger.error({ err: error }, "falha ao carregar catálogo")
    return []
  }
  const assetIds = data.flatMap((r) => (r.image_asset_id ? [r.image_asset_id] : []))
  const assets = new Map<string, { path: string; width: number; height: number }>()
  if (assetIds.length > 0) {
    const res = await supabase.from("prototype_assets").select("id, storage_path, width, height").in("id", assetIds)
    for (const a of res.data ?? []) assets.set(a.id, { path: a.storage_path, width: a.width, height: a.height })
  }
  return data.map((r) => {
    const a = r.image_asset_id ? assets.get(r.image_asset_id) : undefined
    return {
      id: r.id,
      name: r.name,
      category: r.category,
      summary: r.summary,
      description: r.description,
      price: r.price,
      visible: r.visible,
      image: a && r.image_asset_id ? { assetId: r.image_asset_id, ...a } : null,
    }
  })
}

/** Itens visíveis no formato da montagem do site. */
export function catalogEntries(rows: CatalogRow[]): CatalogEntry[] {
  return rows
    .filter((r) => r.visible)
    .map((r) => ({
      name: r.name,
      category: r.category,
      summary: r.summary,
      description: r.description,
      price: r.price,
      image: r.image ? { kind: "asset" as const, ...r.image } : null,
    }))
}
