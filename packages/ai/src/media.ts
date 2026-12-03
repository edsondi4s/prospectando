import {
  isStockImageUrl,
  isStockVideoUrl,
  stockImageSchema,
  stockVideoSchema,
  type MediaLibrary,
  type StockImage,
  type StockVideo,
} from "@leadstudio/site-schema"
import { z } from "zod"

/**
 * Fotos e vídeos de banco licenciado via API oficial do Pexels (uso gratuito,
 * inclusive comercial; o crédito ao autor e ao Pexels aparece no site).
 * Nada de scraping: só a API documentada, com a chave do servidor
 * (PEXELS_API_KEY), nunca exposta ao navegador.
 *
 * A resolução é "melhor esforço": qualquer falha (sem chave, limite, rede)
 * devolve o que já foi encontrado e o site usa placeholders no resto.
 */

export const PEXELS_API_URL = "https://api.pexels.com"

export interface PexelsClientOptions {
  apiKey: string
  baseUrl?: string | undefined
  timeoutMs?: number | undefined
  /** Injetável nos testes. */
  fetch?: typeof fetch | undefined
}

export class MediaError extends Error {
  constructor(
    readonly code: "auth" | "rate_limited" | "unavailable" | "invalid_response",
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = "MediaError"
  }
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
const creditUrl = (primary: string, fallback: string) => (/^https:\/\/www\.pexels\.com\//.test(primary) ? primary : fallback)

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

export class PexelsClient {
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

  private async get(path: string, params: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
    const url = `${this.baseUrl}${path}?${new URLSearchParams(params).toString()}`
    const signals = [AbortSignal.timeout(this.timeoutMs), ...(signal ? [signal] : [])]
    let res: Response
    try {
      res = await this.fetchImpl(url, { headers: { Authorization: this.apiKey }, signal: AbortSignal.any(signals) })
    } catch (err) {
      throw new MediaError("unavailable", "Falha de conexão com o Pexels.", { cause: err })
    }
    if (res.status === 401 || res.status === 403) throw new MediaError("auth", "Chave do Pexels inválida.")
    if (res.status === 429) throw new MediaError("rate_limited", "Limite de requisições do Pexels atingido.")
    if (!res.ok) throw new MediaError("unavailable", `Pexels respondeu ${String(res.status)}.`)
    try {
      return (await res.json()) as unknown
    } catch (err) {
      throw new MediaError("invalid_response", "Resposta do Pexels em formato inesperado.", { cause: err })
    }
  }

  async searchPhotos(query: string, options: { perPage?: number; locale?: string; signal?: AbortSignal } = {}): Promise<StockImage[]> {
    const data = photosResponse.safeParse(
      await this.get("/v1/search", {
        query: query.slice(0, 100),
        per_page: String(options.perPage ?? 5),
        orientation: "landscape",
        ...(options.locale ? { locale: options.locale } : {}),
      }, options.signal),
    )
    if (!data.success) throw new MediaError("invalid_response", "Resposta do Pexels em formato inesperado.")
    return data.data.photos.map(toStockImage).filter((p): p is StockImage => p !== null)
  }

  async searchVideos(query: string, options: { perPage?: number; signal?: AbortSignal } = {}): Promise<StockVideo[]> {
    const data = videosResponse.safeParse(
      await this.get("/videos/search", { query: query.slice(0, 100), per_page: String(options.perPage ?? 6), orientation: "landscape", size: "medium" }, options.signal),
    )
    if (!data.success) throw new MediaError("invalid_response", "Resposta do Pexels em formato inesperado.")
    return data.data.videos.map(toStockVideo).filter((v): v is StockVideo => v !== null)
  }

  /** Verificação da chave (diagnóstico). */
  async check(signal?: AbortSignal): Promise<void> {
    await this.searchPhotos("bakery", { perPage: 1, ...(signal ? { signal } : {}) })
  }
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

/**
 * Resolve fotos para as descrições e, se pedido, um vídeo para o hero. Fotos
 * não se repetem. Erro de chave ou limite interrompe as buscas restantes e
 * devolve o que já foi resolvido.
 */
export async function resolveMedia(client: PexelsClient, request: MediaRequest, options: MediaResolveOptions = {}): Promise<MediaLibrary> {
  const library: MediaLibrary = { images: {} }
  const used = new Set<string>()
  let stopped = false
  const attempt = async <T>(label: string, fn: () => Promise<T>): Promise<T | null> => {
    if (stopped || options.signal?.aborted) return null
    try {
      return await fn()
    } catch (err) {
      options.onWarning?.(`Busca de mídia falhou (${label}).`, err)
      if (err instanceof MediaError && (err.code === "auth" || err.code === "rate_limited")) stopped = true
      return null
    }
  }
  const take = (photos: StockImage[] | null): StockImage | undefined => {
    const photo = photos?.find((p) => !used.has(p.url))
    if (photo) used.add(photo.url)
    return photo
  }
  const signal = options.signal ? { signal: options.signal } : {}

  const generic = request.keywords.length > 0 ? request.keywords.slice(0, 3).join(" ") : (SEGMENT_MEDIA_QUERIES[request.segment ?? "other"] ?? "small business")
  const pool = (await attempt("conjunto geral", () => client.searchPhotos(generic, { perPage: 30, ...signal }))) ?? []

  const unique = [...new Set(request.descriptions.map((d) => d.trim()).filter(Boolean))]
  const max = options.maxDescriptionQueries ?? 10
  for (const [i, description] of unique.entries()) {
    const found = i < max ? await attempt("descrição", () => client.searchPhotos(description, { perPage: 6, locale: "pt-BR", ...signal })) : null
    const photo = take(found) ?? take(pool)
    if (photo) library.images[description] = photo
  }
  const cta = take(pool)
  if (cta) library.ctaImage = cta

  if (request.videoQuery) {
    const query = request.videoQuery
    const videos = await attempt("vídeo", () => client.searchVideos(query, signal))
    const video = videos?.[0]
    if (video) library.heroVideo = video
  }
  return library
}
