import {
  pixabayMirrorPath,
  stockImageSchema,
  stockMirrorUrl,
  stockUrlOk,
  stockVideoSchema,
  type StockImage,
  type StockVideo,
} from "@leadstudio/site-schema"
import { z } from "zod"
import { MediaError, download, getJson, type PhotoHit, type PickContext, type SearchOptions, type StockSource, type StockStore, type VideoHit } from "./media-core"

/**
 * Pixabay (pixabay.com/api/docs): fotos e vídeos de uso gratuito. Regras da
 * API seguidas aqui:
 * - os links devolvidos servem só para mostrar resultados de busca; a mídia
 *   escolhida é baixada e copiada para o Storage (bucket `stock-media`);
 * - as buscas ficam em cache por 24 horas;
 * - a origem (Pixabay) aparece na escolha e o autor recebe crédito no site.
 * A chave vai como parâmetro `key` da URL (exigência da API), então a URL
 * nunca é registrada em log ou mensagem de erro.
 */

export const PIXABAY_API_URL = "https://pixabay.com/api"
const CACHE_MS = 24 * 60 * 60 * 1000
const CACHE_MAX = 300
const MAX_IMAGE_BYTES = 10 * 1024 * 1024
const MAX_VIDEO_BYTES = 40 * 1024 * 1024

export interface PixabayClientOptions {
  apiKey: string
  /** Grava a cópia no Storage; sem ela, só a busca funciona. */
  store?: StockStore | undefined
  baseUrl?: string | undefined
  timeoutMs?: number | undefined
  fetch?: typeof fetch | undefined
  now?: (() => number) | undefined
}

/** Arquivos temporários do Pixabay (prévias e download para a cópia). */
const FILE_URL = /^https:\/\/(?:pixabay\.com\/get\/|cdn\.pixabay\.com\/)[A-Za-z0-9._~/%-]{1,400}$/

const userSchema = { user: z.string().nullish(), user_id: z.number().nullish(), pageURL: z.string() }

const imageSchema = z
  .object({
    id: z.number().int().positive(),
    imageWidth: z.number(),
    imageHeight: z.number(),
    webformatURL: z.string(),
    largeImageURL: z.string(),
    ...userSchema,
  })
  .loose()

const rendition = z.object({ url: z.string(), width: z.number(), height: z.number(), size: z.number().nullish(), thumbnail: z.string().nullish() }).loose()
const videoSchema = z
  .object({
    id: z.number().int().positive(),
    duration: z.number().nullish(),
    videos: z.object({ large: rendition.optional(), medium: rendition.optional(), small: rendition.optional(), tiny: rendition.optional() }).loose(),
    ...userSchema,
  })
  .loose()

const hitsResponse = z.object({ hits: z.array(z.unknown()).default([]) }).loose()

/** Página do autor (pixabay.com/users/nome-id/) ou, sem ela, a da mídia. */
function credit(raw: { user?: string | null | undefined; user_id?: number | null | undefined; pageURL: string }) {
  const name = (raw.user ?? "").replace(/[<>]/g, "").trim().slice(0, 120) || "Pixabay"
  const slug = (raw.user ?? "").toLowerCase().replace(/[^a-z0-9_-]+/g, "")
  const userPage = slug && raw.user_id ? `https://pixabay.com/users/${slug}-${String(raw.user_id)}/` : ""
  const page = raw.pageURL.split("?")[0] ?? ""
  const url = stockUrlOk("pixabay", "credit", userPage) ? userPage : stockUrlOk("pixabay", "credit", page) ? page : "https://pixabay.com/"
  return { name, url }
}

/** O arquivo grande do Pixabay tem até 1280 px de largura. */
const fit1280 = (w: number, h: number) => (w > 1280 ? { width: 1280, height: Math.max(1, Math.round((h * 1280) / w)) } : { width: w, height: h })

const ext = (contentType: string) => (contentType === "image/png" ? "png" : contentType === "image/webp" ? "webp" : "jpg") as "jpg" | "png" | "webp"

/** Escolhe a versão HD (1280 a 1920 px, até 40 MB) em paisagem. */
function pickRendition(v: z.infer<typeof videoSchema>) {
  const candidates = [v.videos.medium, v.videos.large].filter((r): r is z.infer<typeof rendition> => Boolean(r))
  return candidates.find((r) => r.width >= 1280 && r.width <= 1920 && r.width > r.height && (r.size ?? 0) <= MAX_VIDEO_BYTES && FILE_URL.test(r.url) && r.thumbnail && FILE_URL.test(r.thumbnail))
}

export class PixabayClient implements StockSource {
  readonly provider = "pixabay" as const
  readonly label = "Pixabay"
  readonly hasVideos = true
  readonly searchBudget = 10
  private readonly apiKey: string
  private readonly store: StockStore | undefined
  private readonly baseUrl: string
  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch
  private readonly now: () => number
  private readonly cache = new Map<string, { at: number; data: unknown }>()

  constructor(options: PixabayClientOptions) {
    if (!options.apiKey) throw new MediaError("auth", "PIXABAY_API_KEY não configurada.")
    this.apiKey = options.apiKey
    this.store = options.store
    this.baseUrl = (options.baseUrl ?? PIXABAY_API_URL).replace(/\/$/, "")
    this.timeoutMs = options.timeoutMs ?? 15_000
    this.fetchImpl = options.fetch ?? fetch
    this.now = options.now ?? Date.now
  }

  /** GET com cache de 24 h (pedido da API do Pixabay). */
  private async get(path: "" | "/videos", params: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
    const qs = new URLSearchParams({ ...params, safesearch: "true" })
    const cacheKey = `${path}?${qs.toString()}`
    const hit = this.cache.get(cacheKey)
    if (hit && this.now() - hit.at < CACHE_MS) return hit.data
    qs.set("key", this.apiKey)
    const data = await getJson(`${this.baseUrl}${path}/?${qs.toString()}`, { label: this.label, timeoutMs: this.timeoutMs, fetchImpl: this.fetchImpl, signal })
    if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value as string)
    this.cache.set(cacheKey, { at: this.now(), data })
    return data
  }

  private hits(data: unknown): unknown[] {
    const parsed = hitsResponse.safeParse(data)
    if (!parsed.success) throw new MediaError("invalid_response", "Resposta do Pixabay em formato inesperado.")
    return parsed.data.hits
  }

  private lang = (locale?: string): Record<string, string> => (locale?.startsWith("pt") ? { lang: "pt" } : {})

  async searchPhotos(query: string, options: SearchOptions = {}): Promise<PhotoHit[]> {
    const data = await this.get("", {
      q: query.slice(0, 100),
      image_type: "photo",
      orientation: "horizontal",
      min_width: "1280",
      per_page: String(Math.min(Math.max(options.perPage ?? 5, 3), 200)),
      ...this.lang(options.locale),
    }, options.signal)
    return this.hits(data).flatMap((raw) => {
      const p = imageSchema.safeParse(raw)
      if (!p.success || !FILE_URL.test(p.data.webformatURL) || !FILE_URL.test(p.data.largeImageURL)) return []
      return [{ provider: "pixabay" as const, id: String(p.data.id), preview: p.data.webformatURL, ...fit1280(p.data.imageWidth, p.data.imageHeight), creditName: credit(p.data).name }]
    })
  }

  async searchVideos(query: string, options: SearchOptions = {}): Promise<VideoHit[]> {
    const data = await this.get("/videos", {
      q: query.slice(0, 100),
      video_type: "film",
      min_width: "1280",
      per_page: String(Math.min(Math.max(options.perPage ?? 6, 3), 200)),
      ...this.lang(options.locale),
    }, options.signal)
    return this.hits(data).flatMap((raw) => {
      const v = videoSchema.safeParse(raw)
      if (!v.success || (v.data.duration != null && (v.data.duration < 4 || v.data.duration > 60))) return []
      const r = pickRendition(v.data)
      if (!r?.thumbnail) return []
      const tiny = v.data.videos.tiny?.url
      return [{
        provider: "pixabay" as const,
        id: String(v.data.id),
        preview: r.thumbnail,
        ...(tiny && FILE_URL.test(tiny) ? { previewVideo: tiny } : {}),
        width: r.width,
        height: r.height,
        creditName: credit(v.data).name,
      }]
    })
  }

  private requireStore(): StockStore {
    if (!this.store) throw new MediaError("unavailable", "Cópia de mídia do Pixabay não configurada.")
    return this.store
  }

  private async byId(path: "" | "/videos", id: string, signal?: AbortSignal): Promise<unknown> {
    if (!/^\d{1,12}$/.test(id)) throw new MediaError("not_found", "Mídia não encontrada no Pixabay.")
    const raw = this.hits(await this.get(path, { id }, signal))[0]
    if (!raw) throw new MediaError("not_found", "Mídia não encontrada no Pixabay.")
    return raw
  }

  private async mirrorImage(ctx: PickContext, kind: "photo" | "poster", id: number, url: string): Promise<{ url: string; contentType: string }> {
    const store = this.requireStore()
    const file = await download(url, {
      label: this.label,
      timeoutMs: 30_000,
      fetchImpl: this.fetchImpl,
      signal: ctx.signal,
      maxBytes: MAX_IMAGE_BYTES,
      types: ["image/jpeg", "image/png", "image/webp"],
    })
    const path = pixabayMirrorPath(ctx.orgId, kind, id, ext(file.contentType))
    await store(path, file.body, file.contentType, ctx.signal)
    return { url: stockMirrorUrl(path), contentType: file.contentType }
  }

  /** O id do candidato é refeito na API (nunca se confia em URL vinda do navegador). */
  async pickPhoto(id: string, ctx: PickContext): Promise<StockImage> {
    const p = imageSchema.safeParse(await this.byId("", id, ctx.signal))
    if (!p.success || !FILE_URL.test(p.data.largeImageURL)) throw new MediaError("invalid_response", "Foto do Pixabay fora do padrão permitido.")
    const mirror = await this.mirrorImage(ctx, "photo", p.data.id, p.data.largeImageURL)
    const image = stockImageSchema.safeParse({ kind: "stock", provider: "pixabay", url: mirror.url, ...fit1280(p.data.imageWidth, p.data.imageHeight), credit: credit(p.data) })
    if (!image.success) throw new MediaError("invalid_response", "Foto do Pixabay fora do padrão permitido.")
    return image.data
  }

  async pickVideo(id: string, ctx: PickContext): Promise<StockVideo> {
    const v = videoSchema.safeParse(await this.byId("/videos", id, ctx.signal))
    const r = v.success ? pickRendition(v.data) : undefined
    if (!v.success || !r?.thumbnail) throw new MediaError("invalid_response", "Vídeo do Pixabay fora do padrão permitido.")
    const store = this.requireStore()
    const poster = await this.mirrorImage(ctx, "poster", v.data.id, r.thumbnail)
    const file = await download(r.url, {
      label: this.label,
      timeoutMs: 120_000,
      fetchImpl: this.fetchImpl,
      signal: ctx.signal,
      maxBytes: MAX_VIDEO_BYTES,
      types: ["video/mp4"],
    })
    const path = pixabayMirrorPath(ctx.orgId, "video", v.data.id, "mp4")
    await store(path, file.body, "video/mp4", ctx.signal)
    const c = credit(v.data)
    const video = stockVideoSchema.safeParse({
      provider: "pixabay",
      url: stockMirrorUrl(path),
      width: r.width,
      height: r.height,
      poster: { kind: "stock", provider: "pixabay", url: poster.url, width: r.width, height: r.height, credit: c },
      credit: c,
    })
    if (!video.success) throw new MediaError("invalid_response", "Vídeo do Pixabay fora do padrão permitido.")
    return video.data
  }

  async check(signal?: AbortSignal): Promise<void> {
    await this.searchPhotos("bakery", { perPage: 3, signal })
  }
}
