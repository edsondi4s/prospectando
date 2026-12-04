import type { MediaLibrary, StockImage } from "@leadstudio/site-schema"
import { MediaError, type PhotoHit, type StockSource, type StockStore } from "./media-core"
import { PexelsClient } from "./media-pexels"
import { PixabayClient } from "./media-pixabay"
import { UnsplashClient } from "./media-unsplash"

/**
 * Fotos e vídeos de bancos licenciados (Pexels, Unsplash, Pixabay), só pelas
 * APIs oficiais e com a chave do servidor, nunca exposta ao navegador.
 *
 * A resolução é "melhor esforço": qualquer falha (sem chave, limite, rede)
 * passa para o próximo banco configurado e, no fim, devolve o que já foi
 * encontrado; o site usa placeholders no resto.
 */

export * from "./media-core"
export * from "./media-pexels"
export * from "./media-pixabay"
export * from "./media-unsplash"

export interface StockKeys {
  PEXELS_API_KEY?: string | undefined
  UNSPLASH_ACCESS_KEY?: string | undefined
  UNSPLASH_APP_NAME?: string | undefined
  PIXABAY_API_KEY?: string | undefined
}

/**
 * Bancos configurados, na ordem de preferência: Pexels, Unsplash, Pixabay.
 * O Pixabay só entra com `store` (precisa copiar a mídia para o Storage).
 */
export function createStockSources(keys: StockKeys, options: { store?: StockStore | undefined; timeoutMs?: number; fetch?: typeof fetch } = {}): StockSource[] {
  const common = { ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}), ...(options.fetch ? { fetch: options.fetch } : {}) }
  const sources: StockSource[] = []
  if (keys.PEXELS_API_KEY) sources.push(new PexelsClient({ apiKey: keys.PEXELS_API_KEY, ...common }))
  if (keys.UNSPLASH_ACCESS_KEY) sources.push(new UnsplashClient({ accessKey: keys.UNSPLASH_ACCESS_KEY, appName: keys.UNSPLASH_APP_NAME, ...common }))
  if (keys.PIXABAY_API_KEY && options.store) sources.push(new PixabayClient({ apiKey: keys.PIXABAY_API_KEY, store: options.store, ...common }))
  return sources
}

/** Busca genérica por segmento, quando a identidade visual não trouxe palavras-chave. */
export const SEGMENT_MEDIA_QUERIES: Record<string, string> = {
  food: "artisan food restaurant",
  beauty: "beauty salon",
  health: "modern clinic",
  fitness: "gym workout",
  automotive: "car workshop",
  home_services: "home renovation",
  professional_services: "modern office team",
  education: "classroom learning",
  retail: "boutique store",
  pets: "pet grooming dog",
  hospitality: "boutique hotel",
  events: "event celebration",
  other: "small business",
}

export interface MediaRequest {
  /** Descrições das imagens em ordem de importância (hero e "sobre" primeiro). */
  descriptions: string[]
  /** Palavras-chave em inglês da identidade visual. */
  keywords: string[]
  /** Busca do vídeo do hero (só quando o layout é imersivo). */
  videoQuery?: string | undefined
  segment?: string | undefined
}

export interface MediaResolveOptions {
  /** Máximo de buscas por descrição (o resto usa fotos do conjunto geral). */
  maxDescriptionQueries?: number
  signal?: AbortSignal | undefined
  onWarning?: ((message: string, error: unknown) => void) | undefined
}

export interface MediaResolveTarget {
  /** Organização dona do site (pasta das cópias do Pixabay). */
  orgId: string
}

/**
 * Resolve fotos para as descrições e, se pedido, um vídeo para o hero. Fotos
 * não se repetem. Cada busca tenta os bancos na ordem; um banco com chave
 * inválida ou limite atingido sai da vez e o próximo assume.
 */
export async function resolveMedia(
  sources: StockSource | readonly StockSource[],
  request: MediaRequest,
  options: MediaResolveOptions & Partial<MediaResolveTarget> = {},
): Promise<MediaLibrary> {
  const list = Array.isArray(sources) ? [...(sources as readonly StockSource[])] : [sources as StockSource]
  const library: MediaLibrary = { images: {} }
  const blocked = new Set<StockSource>()
  const used = new Set<string>()
  const ctx = { orgId: options.orgId ?? "", signal: options.signal }
  const warn = (label: string, source: StockSource, err: unknown) => {
    options.onWarning?.(`Busca de mídia falhou (${source.label}, ${label}).`, err)
    if (err instanceof MediaError && (err.code === "auth" || err.code === "rate_limited")) blocked.add(source)
  }
  const live = () => list.filter((s) => !blocked.has(s))

  type Found = { source: StockSource; hits: PhotoHit[] }
  /** Primeiro banco que devolver resultados (vazio também passa para o próximo). */
  const search = async (label: string, query: string, perPage: number, locale?: string): Promise<Found | null> => {
    for (const source of live()) {
      if (options.signal?.aborted) return null
      try {
        const hits = await source.searchPhotos(query, { perPage, signal: options.signal, ...(locale ? { locale } : {}) })
        if (hits.length > 0) return { source, hits }
      } catch (err) {
        warn(label, source, err)
      }
    }
    return null
  }
  /** Usa o primeiro candidato ainda não usado (no Pixabay, isso copia a foto). */
  const take = async (found: Found | null): Promise<StockImage | undefined> => {
    if (!found || blocked.has(found.source)) return undefined
    for (const hit of found.hits) {
      const key = `${hit.provider}:${hit.id}`
      if (used.has(key)) continue
      used.add(key)
      try {
        return await found.source.pickPhoto(hit.id, ctx, hit)
      } catch (err) {
        warn("escolha", found.source, err)
        return undefined
      }
    }
    return undefined
  }

  const generic = request.keywords.length > 0 ? request.keywords.slice(0, 3).join(" ") : (SEGMENT_MEDIA_QUERIES[request.segment ?? "other"] ?? "small business")
  const pool = await search("conjunto geral", generic, 30)

  const unique = [...new Set(request.descriptions.map((d) => d.trim()).filter(Boolean))]
  const max = options.maxDescriptionQueries ?? Math.min(...list.map((s) => s.searchBudget), 10)
  for (const [i, description] of unique.entries()) {
    const found = i < max ? await search("descrição", description, 6, "pt-BR") : null
    const photo = (await take(found)) ?? (await take(pool))
    if (photo) library.images[description] = photo
  }
  const cta = await take(pool)
  if (cta) library.ctaImage = cta

  if (request.videoQuery) {
    for (const source of live().filter((s) => s.hasVideos)) {
      if (options.signal?.aborted) break
      try {
        const hit = (await source.searchVideos(request.videoQuery, { perPage: 6, signal: options.signal }))[0]
        if (!hit) continue
        library.heroVideo = await source.pickVideo(hit.id, ctx, hit)
        break
      } catch (err) {
        warn("vídeo", source, err)
      }
    }
  }
  return library
}
