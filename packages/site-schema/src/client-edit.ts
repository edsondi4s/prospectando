import type { SiteDocument } from "./document"
import { updateBusiness, updateSection } from "./editor"
import type { Photo } from "./media"
import { sectionSource } from "./sections"

/**
 * Edição feita pelo cliente da agência: só textos visíveis, fotos enviadas e
 * dados de contato do negócio. O resultado é montado a partir do site
 * publicado (`base`), copiando apenas o que é permitido de `edited`; modelo,
 * cores, estrutura, páginas, SEO e links nunca vêm do cliente.
 */

/** Campos do conteúdo que não são texto visível (não podem ser alterados). */
const LOCKED_KEYS = new Set(["icon", "target", "href", "url", "imageDescription"])

export class ClientEditError extends Error {}

const fail = (message: string): never => {
  throw new ClientEditError(message)
}

/** Mesmo formato do conteúdo, mudando só textos de campos editáveis. */
function textsOnly(base: unknown, edited: unknown, locked = false): unknown {
  if (typeof base === "string") {
    if (typeof edited !== "string") fail("Formato do conteúdo alterado.")
    if (locked && edited !== base) fail("Campo não editável alterado.")
    return edited
  }
  if (Array.isArray(base)) {
    if (!Array.isArray(edited) || edited.length !== base.length) fail("Itens do conteúdo adicionados ou removidos.")
    return base.map((v, i) => textsOnly(v, (edited as unknown[])[i], locked))
  }
  if (base && typeof base === "object") {
    if (!edited || typeof edited !== "object" || Array.isArray(edited)) fail("Formato do conteúdo alterado.")
    const e = edited as Record<string, unknown>
    const keys = Object.keys(base)
    if (Object.keys(e).length !== keys.length || keys.some((k) => !(k in e))) fail("Campos do conteúdo alterados.")
    return Object.fromEntries(keys.map((k) => [k, textsOnly((base as Record<string, unknown>)[k], e[k], locked || LOCKED_KEYS.has(k))]))
  }
  if (base !== edited) fail("Valor do conteúdo alterado.")
  return base
}

const samePhoto = (a: Photo | undefined, b: Photo | undefined) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

/** Dados do negócio que o cliente pode mudar. */
export const CLIENT_BUSINESS_FIELDS = ["name", "phone", "email", "address", "city", "state"] as const

/**
 * Aplica as edições do cliente sobre o site publicado. `canUseAsset` diz se
 * uma foto enviada pertence a este site. Lança `ClientEditError` se o
 * documento editado mudar algo fora do permitido.
 */
export function applyClientEdits(base: SiteDocument, edited: SiteDocument, canUseAsset: (assetId: string) => boolean): SiteDocument {
  let doc = base

  const business = { ...base.business }
  for (const key of CLIENT_BUSINESS_FIELDS) {
    const value = edited.business[key]
    if (value === undefined) Reflect.deleteProperty(business, key)
    else (business as Record<string, string>)[key] = value
  }
  if (!business.name) fail("O nome do negócio é obrigatório.")
  if (JSON.stringify(business) !== JSON.stringify(base.business)) doc = updateBusiness(doc, business)

  if (edited.pages.length !== base.pages.length) fail("Páginas adicionadas ou removidas.")
  for (const page of base.pages) {
    const ePage = edited.pages.find((p) => p.id === page.id) ?? fail("Página não encontrada.")
    const eSections = ePage.root.children ?? []
    for (const node of page.root.children ?? []) {
      const src = sectionSource(node)
      const eNode = eSections.find((s) => s.id === node.id)
      const eSrc = eNode ? sectionSource(eNode) : null
      if (!src) continue
      if (!eSrc || eSrc.kind !== src.kind) fail("Seções alteradas.")
      const content = textsOnly(src.content, eSrc?.content)

      const images = { ...(src.media?.images ?? {}) }
      for (const [slot, photo] of Object.entries(eSrc?.media?.images ?? {})) {
        if (!(slot in images) && !photo) continue
        if (samePhoto(images[slot], photo)) continue
        if (photo.kind !== "asset" || !canUseAsset(photo.assetId)) fail("Foto não permitida.")
        images[slot] = photo
      }
      const contentChanged = JSON.stringify(content) !== JSON.stringify(src.content)
      const imagesChanged = JSON.stringify(images) !== JSON.stringify(src.media?.images ?? {})
      if (!contentChanged && !imagesChanged) continue
      const current = doc.pages.find((p) => p.id === page.id)?.root.children?.find((s) => s.id === node.id)
      const curSrc = current ? sectionSource(current) : null
      doc = updateSection(doc, page.id, node.id, imagesChanged ? { content, media: { ...(curSrc?.media ?? { images: {} }), images } } : { content })
    }
  }
  return doc
}
