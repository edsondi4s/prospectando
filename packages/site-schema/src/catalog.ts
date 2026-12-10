import type { CatalogItem } from "./section-content"

/** Prefixo das páginas de cada item do catálogo (ex.: /catalogo/banho-e-tosa). */
export const CATALOG_BASE_PATH = "/catalogo"

/** Trecho de URL a partir do nome: sem acentos, minúsculo, só letras, números e hífens. */
export function catalogSlug(name: string): string {
  const slug = name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "")
  return slug || "item"
}

/** Trechos de URL únicos, na ordem dos itens (nomes repetidos ganham -2, -3…). */
export function catalogItemSlugs(items: readonly Pick<CatalogItem, "name">[]): string[] {
  const seen = new Map<string, number>()
  return items.map((item) => {
    const base = catalogSlug(item.name)
    const count = (seen.get(base) ?? 0) + 1
    seen.set(base, count)
    return count === 1 ? base : `${base}-${String(count)}`
  })
}

export const catalogItemPath = (slug: string): string => `${CATALOG_BASE_PATH}/${slug}`

/** Trecho do item a partir do caminho da página (/catalogo/<trecho>), ou null. */
export function catalogSlugFromPath(path: string): string | null {
  const m = /^\/catalogo\/([a-z0-9-]{1,70})$/.exec(path)
  return m?.[1] ?? null
}

/** Preço exibido: o texto do negócio ou "Sob consulta". */
export const catalogPriceLabel = (item: Pick<CatalogItem, "price">): string => item.price.trim() || "Sob consulta"

/** Mensagem pronta do WhatsApp para o item. */
export function catalogOrderMessage(item: Pick<CatalogItem, "name" | "price">): string {
  const price = item.price.trim()
  return `Olá! Vi no site: *${item.name}*${price ? ` (${price})` : ""}. Gostaria de mais informações.`
}

/** Link do WhatsApp com a mensagem preenchida (o apóstrofo também é codificado para o link ser seguro). */
export function catalogOrderHref(phoneDigits: string, item: Pick<CatalogItem, "name" | "price">): string {
  const text = encodeURIComponent(catalogOrderMessage(item)).replace(/'/g, "%27")
  return `https://wa.me/${phoneDigits}?text=${text}`
}
