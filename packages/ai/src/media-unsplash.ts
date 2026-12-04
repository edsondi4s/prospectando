import { stockImageSchema, stockImageUrl, type StockImage, type StockVideo } from "@leadstudio/site-schema"
import { z } from "zod"
import { MediaError, getJson, type PhotoHit, type PickContext, type SearchOptions, type StockSource } from "./media-core"

/**
 * Unsplash (unsplash.com/developers): só fotos. Regras da API seguidas aqui:
 * - a foto é exibida direto de images.unsplash.com, com o `ixid` preservado;
 * - ao usar uma foto, avisa o endpoint `download_location`;
 * - crédito ao autor e ao Unsplash, com `utm_source` = nome do app cadastrado;
 * - fotos Unsplash+ (pagas) ficam de fora.
 */

export const UNSPLASH_API_URL = "https://api.unsplash.com"

export interface UnsplashClientOptions {
  /** Access Key do app (enviada como `Client-ID`). */
  accessKey: string
  /** Nome do app cadastrado no Unsplash (vai no `utm_source` do crédito). */
  appName?: string | undefined
  baseUrl?: string | undefined
  timeoutMs?: number | undefined
  fetch?: typeof fetch | undefined
}

const photoSchema = z
  .object({
    id: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
    width: z.number(),
    height: z.number(),
    color: z.string().nullish(),
    premium: z.boolean().nullish(),
    plus: z.boolean().nullish(),
    urls: z.object({ raw: z.string() }).loose(),
    links: z.object({ html: z.string(), download_location: z.string().optional() }).loose(),
    user: z.object({ name: z.string().nullish(), username: z.string().nullish(), links: z.object({ html: z.string() }).loose() }).loose(),
  })
  .loose()

const searchResponse = z.object({ results: z.array(z.unknown()).default([]) }).loose()

const TRACK_URL = /^https:\/\/api\.unsplash\.com\/photos\/[A-Za-z0-9_-]{1,40}\/download(\?[A-Za-z0-9_=&.-]{0,400})?$/

/** URL canônica: images.unsplash.com/photo-… só com o `ixid` (o renderer acrescenta o tamanho). */
function canonical(raw: string): string | null {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== "https:" || url.hostname !== "images.unsplash.com" || !/^\/photo-[A-Za-z0-9-]{6,80}$/.test(url.pathname)) return null
  const ixid = url.searchParams.get("ixid")
  return `https://images.unsplash.com${url.pathname}${ixid && /^[A-Za-z0-9_-]{1,300}$/.test(ixid) ? `?ixid=${ixid}` : ""}`
}

export function toUnsplashImage(raw: unknown, appName: string): { image: StockImage; track?: string } | null {
  const p = photoSchema.safeParse(raw)
  if (!p.success || p.data.premium === true || p.data.plus === true) return null
  const url = canonical(p.data.urls.raw)
  if (!url) return null
  const utm = `?utm_source=${encodeURIComponent(appName)}&utm_medium=referral`
  const page = p.data.user.links.html.split("?")[0] ?? ""
  const fallback = p.data.links.html.split("?")[0] ?? ""
  const creditPage = /^https:\/\/unsplash\.com\//.test(page) ? page : fallback
  const avg = p.data.color && /^#[0-9a-f]{6}$/i.test(p.data.color) ? p.data.color : undefined
  const image = stockImageSchema.safeParse({
    kind: "stock",
    provider: "unsplash",
    url,
    width: p.data.width,
    height: p.data.height,
    ...(avg ? { avgColor: avg } : {}),
    credit: { name: (p.data.user.name ?? p.data.user.username ?? "").slice(0, 120) || "Unsplash", url: `${creditPage}${utm}` },
  })
  if (!image.success) return null
  const track = p.data.links.download_location
  return { image: image.data, ...(track && TRACK_URL.test(track) ? { track } : {}) }
}

export class UnsplashClient implements StockSource {
  readonly provider = "unsplash" as const
  readonly label = "Unsplash"
  readonly hasVideos = false
  /** O plano de demonstração permite 50 requisições por hora. */
  readonly searchBudget = 4
  private readonly accessKey: string
  private readonly appName: string
  private readonly baseUrl: string
  private readonly timeoutMs: number
  private readonly fetchImpl: typeof fetch

  constructor(options: UnsplashClientOptions) {
    if (!options.accessKey) throw new MediaError("auth", "UNSPLASH_ACCESS_KEY não configurada.")
    this.accessKey = options.accessKey
    this.appName = /^[a-z0-9_-]{1,40}$/i.test(options.appName ?? "") ? (options.appName as string) : "leadstudio"
    this.baseUrl = (options.baseUrl ?? UNSPLASH_API_URL).replace(/\/$/, "")
    this.timeoutMs = options.timeoutMs ?? 15_000
    this.fetchImpl = options.fetch ?? fetch
  }

  private get(url: string, signal?: AbortSignal): Promise<unknown> {
    return getJson(url, {
      label: this.label,
      timeoutMs: this.timeoutMs,
      fetchImpl: this.fetchImpl,
      headers: { Authorization: `Client-ID ${this.accessKey}`, "Accept-Version": "v1" },
      signal,
    })
  }

  async searchPhotos(query: string, options: SearchOptions = {}): Promise<PhotoHit[]> {
    const qs = new URLSearchParams({
      query: query.slice(0, 100),
      per_page: String(Math.min(options.perPage ?? 5, 30)),
      orientation: "landscape",
      content_filter: "high",
      ...(options.locale?.startsWith("pt") ? { lang: "pt" } : {}),
    })
    const data = searchResponse.safeParse(await this.get(`${this.baseUrl}/search/photos?${qs.toString()}`, options.signal))
    if (!data.success) throw new MediaError("invalid_response", "Resposta do Unsplash em formato inesperado.")
    return data.data.results.flatMap((raw) => {
      const r = toUnsplashImage(raw, this.appName)
      if (!r) return []
      const id = (raw as { id: string }).id
      return [{
        provider: "unsplash" as const,
        id,
        preview: stockImageUrl(r.image.url, 400),
        width: r.image.width,
        height: r.image.height,
        creditName: r.image.credit.name,
        ready: r.image,
        track: r.track,
      }]
    })
  }

  searchVideos(): Promise<never[]> {
    return Promise.resolve([])
  }

  /** Aviso de download exigido pela API; falha não impede o uso da foto. */
  private async trackDownload(track: string | undefined, signal?: AbortSignal): Promise<void> {
    // Só o endpoint oficial (a chave nunca vai para outro host).
    if (!track || !TRACK_URL.test(track)) return
    await this.get(track, signal).catch(() => undefined)
  }

  async pickPhoto(id: string, ctx: PickContext, hit?: PhotoHit): Promise<StockImage> {
    if (hit?.ready) {
      await this.trackDownload(hit.track, ctx.signal)
      return hit.ready
    }
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(id)) throw new MediaError("not_found", "Foto não encontrada no Unsplash.")
    const r = toUnsplashImage(await this.get(`${this.baseUrl}/photos/${id}`, ctx.signal), this.appName)
    if (!r) throw new MediaError("invalid_response", "Foto do Unsplash fora do padrão permitido.")
    await this.trackDownload(r.track, ctx.signal)
    return r.image
  }

  pickVideo(): Promise<StockVideo> {
    return Promise.reject(new MediaError("not_found", "O Unsplash não tem vídeos."))
  }

  async check(signal?: AbortSignal): Promise<void> {
    await this.searchPhotos("bakery", { perPage: 1, signal })
  }
}
