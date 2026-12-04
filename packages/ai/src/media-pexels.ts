import {
  isStockImageUrl,
  isStockVideoUrl,
  stockImageSchema,
  stockImageUrl,
  stockUrlOk,
  stockVideoSchema,
  type StockImage,
  type StockVideo,
} from "@leadstudio/site-schema"
import { z } from "zod"
import { MediaError, getJson, type PhotoHit, type PickContext, type SearchOptions, type StockSource, type VideoHit } from "./media-core"

/**
 * Pexels (pexels.com/api): fotos e vídeos de uso gratuito, inclusive
 * comercial; o crédito ao autor e ao Pexels aparece no site. A mídia é
 * exibida direto da CDN do Pexels.
 */

export const PEXELS_API_URL = "https://api.pexels.com"

export interface PexelsClientOptions {
  apiKey: string
  baseUrl?: string | undefined
  timeoutMs?: number | undefined
  /** Injetável nos testes. */
  fetch?: typeof fetch | undefined
}

const photoSchema = z
  .object({
    id: z.number(),
    width: z.number(),
    height: z.number(),
    url: z.string(),
    photographer: z.string(),
    photographer_url: z.string(),
    avg_color: z.string().nullish(),
    src: z.object({ original: z.string() }).loose(),
  })
  .loose()

const videoSchema = z
  .object({
    id: z.number(),
    width: z.number(),
    height: z.number(),
    url: z.string(),
    image: z.string(),
    duration: z.number().optional(),
    user: z.object({ name: z.string(), url: z.string() }).loose(),
    video_files: z.array(
      z
        .object({
          quality: z.string().nullish(),
          file_type: z.string().nullish(),
          width: z.number().nullish(),
          height: z.number().nullish(),
          link: z.string(),
        })
        .loose(),
    ),
  })
  .loose()

const photosResponse = z.object({ photos: z.array(z.unknown()).default([]) }).loose()
const videosResponse = z.object({ videos: z.array(z.unknown()).default([]) }).loose()

const stripQuery = (url: string) => url.split("?")[0] ?? url
const creditUrl = (primary: string, fallback: string) => (stockUrlOk("pexels", "credit", primary) ? primary : fallback)

/** Converte uma foto da API no formato do documento (ou null se fora do padrão permitido). */
export function toStockImage(raw: unknown): StockImage | null {
  const p = photoSchema.safeParse(raw)
  if (!p.success) return null
  const url = stripQuery(p.data.src.original)
  if (!isStockImageUrl(url)) return null
  const avg = p.data.avg_color && /^#[0-9a-f]{6}$/i.test(p.data.avg_color) ? p.data.avg_color : undefined
  const image = stockImageSchema.safeParse({
    kind: "stock",
    provider: "pexels",
    url,
    width: p.data.width,
    height: p.data.height,
    ...(avg ? { avgColor: avg } : {}),
    credit: { name: p.data.photographer.slice(0, 120) || "Pexels", url: creditUrl(p.data.photographer_url, p.data.url) },
  })
  return image.success ? image.data : null
}

/** Escolhe o arquivo MP4 em HD (até 1920 px) e monta o vídeo com pôster. */
export function toStockVideo(raw: unknown): StockVideo | null {
  const v = videoSchema.safeParse(raw)
  if (!v.success || v.data.width < v.data.height) return null
  if (v.data.duration !== undefined && (v.data.duration < 4 || v.data.duration > 60)) return null
  const files = v.data.video_files
    .filter((f) => f.file_type === "video/mp4" && isStockVideoUrl(f.link) && (f.width ?? 0) >= 1280 && (f.width ?? 0) <= 1920)
    .sort((a, b) => (b.width ?? 0) - (a.width ?? 0))
  const file = files[0]
  const poster = stripQuery(v.data.image)
  if (!file || !isStockImageUrl(poster)) return null
  const credit = { name: v.data.user.name.slice(0, 120) || "Pexels", url: creditUrl(v.data.user.url, v.data.url) }
  const video = stockVideoSchema.safeParse({
    provider: "pexels",
    url: file.link,
    width: file.width,
    height: file.height ?? Math.round(((file.width ?? 1920) * v.data.height) / v.data.width),
    poster: { kind: "stock", provider: "pexels", url: poster, width: v.data.width, height: v.data.height, credit },
    credit,
  })
  return video.success ? video.data : null
}

const photoHit = (image: StockImage, id: number): PhotoHit => ({
  provider: "pexels",
  id: String(id),
  preview: stockImageUrl(image.url, 400),
  width: image.width,
  height: image.height,
  creditName: image.credit.name,
  ready: image,
})

const videoHit = (video: StockVideo, id: number): VideoHit => ({
  provider: "pexels",
  id: String(id),
  preview: stockImageUrl(video.poster.url, 400),
  previewVideo: video.url,
  width: video.width,
  height: video.height,
  creditName: video.credit.name,
  ready: video,
})

const idOf = (raw: unknown) => (raw && typeof raw === "object" && "id" in raw && typeof raw.id === "number" ? raw.id : 0)

export class PexelsClient implements StockSource {
  readonly provider = "pexels" as const
  readonly label = "Pexels"
  readonly hasVideos = true
  readonly searchBudget = 10
  private readonly apiKey: string
  private readonly baseUrl: string
  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch

  constructor(options: PexelsClientOptions) {
    if (!options.apiKey) throw new MediaError("auth", "PEXELS_API_KEY não configurada.")
    this.apiKey = options.apiKey
    this.baseUrl = (options.baseUrl ?? PEXELS_API_URL).replace(/\/$/, "")
    this.timeoutMs = options.timeoutMs ?? 15_000
    this.fetchImpl = options.fetch ?? fetch
  }

  private get(path: string, params: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
    const qs = new URLSearchParams(params).toString()
    return getJson(`${this.baseUrl}${path}${qs ? `?${qs}` : ""}`, {
      label: this.label,
      timeoutMs: this.timeoutMs,
      fetchImpl: this.fetchImpl,
      headers: { Authorization: this.apiKey },
      signal,
    })
  }

  async searchPhotos(query: string, options: SearchOptions = {}): Promise<PhotoHit[]> {
    const data = photosResponse.safeParse(
      await this.get("/v1/search", {
        query: query.slice(0, 100),
        per_page: String(Math.min(options.perPage ?? 5, 80)),
        orientation: "landscape",
        ...(options.locale ? { locale: options.locale } : {}),
      }, options.signal),
    )
    if (!data.success) throw new MediaError("invalid_response", "Resposta do Pexels em formato inesperado.")
    return data.data.photos.flatMap((raw) => {
      const image = toStockImage(raw)
      return image ? [photoHit(image, idOf(raw))] : []
    })
  }

  async searchVideos(query: string, options: SearchOptions = {}): Promise<VideoHit[]> {
    const data = videosResponse.safeParse(
      await this.get("/videos/search", { query: query.slice(0, 100), per_page: String(Math.min(options.perPage ?? 6, 80)), orientation: "landscape", size: "medium" }, options.signal),
    )
    if (!data.success) throw new MediaError("invalid_response", "Resposta do Pexels em formato inesperado.")
    return data.data.videos.flatMap((raw) => {
      const video = toStockVideo(raw)
      return video ? [videoHit(video, idOf(raw))] : []
    })
  }

  async pickPhoto(id: string, ctx: PickContext, hit?: PhotoHit): Promise<StockImage> {
    if (hit?.ready) return hit.ready
    if (!/^\d{1,12}$/.test(id)) throw new MediaError("not_found", "Foto não encontrada no Pexels.")
    const image = toStockImage(await this.get(`/v1/photos/${id}`, {}, ctx.signal))
    if (!image) throw new MediaError("invalid_response", "Foto do Pexels fora do padrão permitido.")
    return image
  }

  async pickVideo(id: string, ctx: PickContext, hit?: VideoHit): Promise<StockVideo> {
    if (hit?.ready) return hit.ready
    if (!/^\d{1,12}$/.test(id)) throw new MediaError("not_found", "Vídeo não encontrado no Pexels.")
    const video = toStockVideo(await this.get(`/videos/videos/${id}`, {}, ctx.signal))
    if (!video) throw new MediaError("invalid_response", "Vídeo do Pexels fora do padrão permitido.")
    return video
  }

  async check(signal?: AbortSignal): Promise<void> {
    await this.searchPhotos("bakery", { perPage: 1, signal })
  }
}
