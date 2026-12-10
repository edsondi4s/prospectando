import { z } from "zod"

/**
 * Mídia de bancos licenciados, com crédito ao autor:
 * - Pexels e Unsplash: a foto é exibida direto da CDN do provedor (o Unsplash
 *   exige esse uso, com o parâmetro `ixid` preservado);
 * - Pixabay (legado, fora de uso): a busca foi removida, mas as cópias já
 *   salvas no Storage do Supabase (bucket `stock-media`, por organização,
 *   caminho relativo no documento) continuam válidas para os sites existentes.
 * As URLs ficam restritas a esses formatos para que o documento nunca aponte
 * para domínios arbitrários (CSP e privacidade).
 */

export const STOCK_PROVIDERS = ["pexels", "unsplash", "pixabay"] as const
export type StockProvider = (typeof STOCK_PROVIDERS)[number]
export const STOCK_PROVIDER_LABEL: Record<StockProvider, string> = { pexels: "Pexels", unsplash: "Unsplash", pixabay: "Pixabay" }
/** Bancos em que a busca e a escolha estão ativas (o Pixabay só existe nos documentos antigos). */
export const SEARCHABLE_STOCK_PROVIDERS = ["unsplash"] as const satisfies readonly StockProvider[]

export const STOCK_IMAGE_HOST = "images.pexels.com"
export const STOCK_VIDEO_HOST = "videos.pexels.com"
export const UNSPLASH_IMAGE_HOST = "images.unsplash.com"
export const STOCK_MEDIA_BUCKET = "stock-media"

const UUID_RE = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
const MIRROR = `/storage/v1/object/public/${STOCK_MEDIA_BUCKET}/org/${UUID_RE}/pixabay/`

const URLS = {
  pexels: {
    image: /^https:\/\/images\.pexels\.com\/(?:photos|videos)\/\d{1,12}\/[a-z0-9._-]{1,120}\.(?:jpe?g|png|webp)$/i,
    video: /^https:\/\/videos\.pexels\.com\/video-files\/[a-z0-9._/-]{1,200}\.mp4$/i,
    credit: /^https:\/\/www\.pexels\.com\/[a-z0-9@._/%-]{1,300}$/i,
  },
  unsplash: {
    image: /^https:\/\/images\.unsplash\.com\/photo-[A-Za-z0-9-]{6,80}(?:\?ixid=[A-Za-z0-9_-]{1,300})?$/,
    video: /(?!)/,
    credit: /^https:\/\/unsplash\.com\/[a-z0-9@._/%-]{1,300}\?utm_source=[a-z0-9_-]{1,40}&utm_medium=referral$/i,
  },
  pixabay: {
    image: new RegExp(`^${MIRROR}(?:photo|poster)-\\d{1,12}\\.(?:jpg|png|webp)$`),
    video: new RegExp(`^${MIRROR}video-\\d{1,12}\\.mp4$`),
    credit: /^https:\/\/pixabay\.com\/[a-z0-9@._/%-]{1,300}$/i,
  },
} satisfies Record<StockProvider, Record<"image" | "video" | "credit", RegExp>>

const ANY_IMAGE = (url: string) => STOCK_PROVIDERS.some((p) => URLS[p].image.test(url))
const ANY_VIDEO = (url: string) => STOCK_PROVIDERS.some((p) => URLS[p].video.test(url))
const ANY_CREDIT = (url: string) => STOCK_PROVIDERS.some((p) => URLS[p].credit.test(url))
const HEX = /^#[0-9a-f]{6}$/i

/** A URL é do formato permitido para o provedor? */
export function stockUrlOk(provider: StockProvider, kind: "image" | "video" | "credit", url: string): boolean {
  return URLS[provider][kind].test(url)
}

/** Caminho no bucket `stock-media` de uma cópia do Pixabay (sem a barra e o prefixo público). */
export function pixabayMirrorPath(orgId: string, kind: "photo" | "poster" | "video", id: number, ext: "jpg" | "png" | "webp" | "mp4"): string {
  return `org/${orgId}/pixabay/${kind}-${String(id)}.${ext}`
}

/** URL relativa (ao Supabase) guardada no documento para a cópia do Pixabay. */
export function stockMirrorUrl(path: string): string {
  return `/storage/v1/object/public/${STOCK_MEDIA_BUCKET}/${path}`
}

const clean = (max: number) =>
  z
    .string()
    .max(max)
    .transform((v) => [...v].filter((ch) => (ch.codePointAt(0) ?? 0) >= 32 && ch !== "\u007f" && ch !== "<" && ch !== ">").join("").trim())

export const stockCreditSchema = z
  .object({
    /** Nome do autor, exibido no crédito. */
    name: clean(120).pipe(z.string().min(1)),
    /** Página do autor ou da foto no provedor. */
    url: z.string().max(400).refine(ANY_CREDIT, "Link de crédito inválido."),
  })
  .strict()

/** Foto do banco: URL original (sem parâmetros de tamanho); o renderer pede o tamanho certo. */
export const stockImageSchema = z
  .object({
    kind: z.literal("stock"),
    provider: z.enum(STOCK_PROVIDERS),
    url: z.string().max(500).refine(ANY_IMAGE, "Imagem fora do banco permitido."),
    width: z.number().int().min(1).max(20_000),
    height: z.number().int().min(1).max(20_000),
    /** Cor média, usada como fundo enquanto a foto carrega. */
    avgColor: z.string().regex(HEX).optional(),
    credit: stockCreditSchema,
  })
  .strict()
  .refine((v) => URLS[v.provider].image.test(v.url) && URLS[v.provider].credit.test(v.credit.url), {
    message: "Imagem ou crédito não correspondem ao banco informado.",
    path: ["url"],
  })
export type StockImage = z.infer<typeof stockImageSchema>

export const stockVideoSchema = z
  .object({
    provider: z.enum(["pexels", "pixabay"]),
    url: z.string().max(500).refine(ANY_VIDEO, "Vídeo fora do banco permitido."),
    width: z.number().int().min(1).max(8_000),
    height: z.number().int().min(1).max(8_000),
    /** Quadro exibido antes do vídeo e para quem prefere menos movimento. */
    poster: stockImageSchema,
    credit: stockCreditSchema,
  })
  .strict()
  .refine((v) => URLS[v.provider].video.test(v.url) && URLS[v.provider].credit.test(v.credit.url) && v.poster.provider === v.provider, {
    message: "Vídeo ou crédito não correspondem ao banco informado.",
    path: ["url"],
  })
export type StockVideo = z.infer<typeof stockVideoSchema>

/** ID de vídeo do YouTube (11 caracteres). */
export const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/

/**
 * Vídeo do YouTube como fundo da abertura: guarda só o ID (e o segundo de
 * início). O player é montado no cliente, sem som e sem controles, pelo
 * domínio youtube-nocookie.com.
 */
export const youtubeVideoSchema = z
  .object({
    provider: z.literal("youtube"),
    id: z.string().regex(YOUTUBE_ID, "ID de vídeo do YouTube inválido."),
    start: z.number().int().min(0).max(86_400).optional(),
    /** Vídeo em formato de cinema (faixas pretas em cima e embaixo): amplia mais para cortá-las. */
    crop: z.boolean().optional(),
  })
  .strict()
export type YouTubeVideo = z.infer<typeof youtubeVideoSchema>

/** Vídeo de fundo da abertura: link do YouTube ou vídeo de banco (sites antigos). */
export const heroVideoSchema = z.union([youtubeVideoSchema, stockVideoSchema])
export type HeroVideo = z.infer<typeof heroVideoSchema>

const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtu.be", "www.youtube-nocookie.com", "youtube-nocookie.com"])

/** "90", "90s", "1m30s", "1h2m3s" → segundos. */
function parseStart(raw: string | null): number | undefined {
  if (!raw) return undefined
  const plain = /^(\d{1,6})s?$/.exec(raw)
  if (plain) return Math.min(Number(plain[1]), 86_400)
  const m = /^(?:(\d{1,2})h)?(?:(\d{1,4})m)?(?:(\d{1,6})s)?$/.exec(raw)
  if (!m || (!m[1] && !m[2] && !m[3])) return undefined
  return Math.min(Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0), 86_400)
}

/**
 * Lê um link do YouTube (watch, youtu.be, shorts, embed, live) ou um ID solto.
 * Devolve null quando não reconhece.
 */
export function parseYouTubeUrl(input: string): YouTubeVideo | null {
  const text = input.trim()
  if (YOUTUBE_ID.test(text)) return { provider: "youtube", id: text }
  let url: URL
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`)
  } catch {
    return null
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null
  const host = url.hostname.toLowerCase()
  if (!YOUTUBE_HOSTS.has(host)) return null
  const parts = url.pathname.split("/").filter(Boolean)
  let id: string | null | undefined
  if (host === "youtu.be") id = parts[0]
  else if (parts[0] === "watch") id = url.searchParams.get("v")
  else if (parts[0] && ["shorts", "embed", "live", "v"].includes(parts[0])) id = parts[1]
  if (!id || !YOUTUBE_ID.test(id)) return null
  const start = parseStart(url.searchParams.get("t") ?? url.searchParams.get("start"))
  return { provider: "youtube", id, ...(start ? { start } : {}) }
}

/** Endereço do player de fundo (sem som, em loop, sem controles). */
export function youtubeEmbedUrl(video: YouTubeVideo): string {
  const q = new URLSearchParams({
    autoplay: "1",
    mute: "1",
    loop: "1",
    playlist: video.id,
    controls: "0",
    playsinline: "1",
    rel: "0",
    modestbranding: "1",
    disablekb: "1",
    iv_load_policy: "3",
    fs: "0",
  })
  if (video.start) q.set("start", String(video.start))
  return `https://www.youtube-nocookie.com/embed/${video.id}?${q.toString()}`
}

/** Miniatura pública do vídeo (usada como capa enquanto o player carrega). */
export function youtubeThumbUrl(id: string): string {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
}

/** Caminho de imagem enviada no editor: org/{org}/prototypes/{protótipo}/{uuid}.{webp|jpg|png}. */
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
export const ASSET_PATH = new RegExp(`^org/${UUID}/prototypes/${UUID}/${UUID}\\.(?:webp|jpg|png)$`)
export const SITE_ASSETS_BUCKET = "site-assets"

/** Imagem enviada pelo usuário (Storage do Supabase, bucket público de sites). */
export const assetImageSchema = z
  .object({
    kind: z.literal("asset"),
    assetId: z.uuid(),
    path: z.string().regex(ASSET_PATH, "Caminho de imagem inválido."),
    width: z.number().int().min(1).max(10_000),
    height: z.number().int().min(1).max(10_000),
    avgColor: z.string().regex(HEX).optional(),
  })
  .strict()
export type AssetImage = z.infer<typeof assetImageSchema>

/** Foto real (banco licenciado ou enviada): o que pode substituir um placeholder. */
export const photoSchema = z.discriminatedUnion("kind", [stockImageSchema, assetImageSchema])
export type Photo = z.infer<typeof photoSchema>

/** Caminho público de uma imagem enviada (relativo à URL do Supabase). */
export function assetPublicPath(path: string): string {
  return `/storage/v1/object/public/${SITE_ASSETS_BUCKET}/${path}`
}

/** Fundo de seção com foto (e vídeo opcional) e camada escura para legibilidade. */
export const backdropSchema = z
  .object({
    /** Sem foto: fundo em degradê com as cores da marca. */
    image: photoSchema.optional(),
    video: heroVideoSchema.optional(),
    /** Fotos seguintes do carrossel da abertura (a primeira é `image`). */
    slides: z.array(photoSchema).max(4).optional(),
    /** dark = camada escura e texto claro; brand = camada na cor da marca; none = foto limpa (o texto fica num card). */
    overlay: z.enum(["dark", "brand", "none"]),
  })
  .strict()
export type Backdrop = z.infer<typeof backdropSchema>

/**
 * Mídia resolvida para uma geração: fotos por descrição (a mesma usada nos
 * placeholders) e um vídeo opcional para o hero.
 */
export interface MediaLibrary {
  images: Record<string, Photo>
  heroVideo?: HeroVideo | undefined
  /** Foto de fundo da chamada final (camada na cor da marca). */
  ctaImage?: Photo | undefined
}

export const mediaLibrarySchema = z
  .object({
    images: z.record(z.string().max(200), photoSchema),
    heroVideo: heroVideoSchema.optional(),
    ctaImage: photoSchema.optional(),
  })
  .strict()

/**
 * URL da foto no tamanho pedido. Pexels e Unsplash redimensionam na CDN; a
 * cópia do Pixabay é relativa ao Supabase (`base` = URL pública do projeto)
 * e tem um tamanho só (até 1280 px).
 */
export function stockImageUrl(url: string, width: number, base = ""): string {
  const w = String(Math.round(width))
  if (url.startsWith("/")) return `${base.replace(/\/$/, "")}${url}`
  if (url.startsWith(`https://${UNSPLASH_IMAGE_HOST}/`)) return `${url}${url.includes("?") ? "&" : "?"}w=${w}&q=75&fit=max&auto=format`
  return `${url}?auto=compress&cs=tinysrgb&w=${w}`
}

/** URL do vídeo para tocar (cópia do Pixabay é relativa ao Supabase). */
export function stockVideoUrl(url: string, base = ""): string {
  return url.startsWith("/") ? `${base.replace(/\/$/, "")}${url}` : url
}

/** A foto tem um tamanho só (sem redimensionamento na CDN)? */
export function isFixedSizeStock(url: string): boolean {
  return url.startsWith("/")
}

export function isStockImageUrl(url: string): boolean {
  return ANY_IMAGE(url)
}

export function isStockVideoUrl(url: string): boolean {
  return ANY_VIDEO(url)
}
