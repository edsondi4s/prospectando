import { z } from "zod"

/**
 * Mídia de banco de imagens licenciado (Pexels: uso gratuito, inclusive
 * comercial, com crédito). As URLs ficam restritas aos hosts do provedor para
 * que o documento nunca aponte para domínios arbitrários (CSP e privacidade).
 */

export const STOCK_IMAGE_HOST = "images.pexels.com"
export const STOCK_VIDEO_HOST = "videos.pexels.com"

const IMAGE_URL = /^https:\/\/images\.pexels\.com\/(?:photos|videos)\/\d{1,12}\/[a-z0-9._-]{1,120}\.(?:jpe?g|png|webp)$/i
const VIDEO_URL = /^https:\/\/videos\.pexels\.com\/video-files\/[a-z0-9._/-]{1,200}\.mp4$/i
const PAGE_URL = /^https:\/\/www\.pexels\.com\/[a-z0-9@._/%-]{1,300}$/i
const HEX = /^#[0-9a-f]{6}$/i

const clean = (max: number) =>
  z
    .string()
    .max(max)
    .transform((v) => [...v].filter((ch) => (ch.codePointAt(0) ?? 0) >= 32 && ch !== "\u007f" && ch !== "<" && ch !== ">").join("").trim())

export const stockCreditSchema = z
  .object({
    /** Nome do autor, exibido no crédito. */
    name: clean(120).pipe(z.string().min(1)),
    /** Página do autor ou da foto no Pexels. */
    url: z.string().regex(PAGE_URL, "Link de crédito inválido."),
  })
  .strict()

/** Foto do banco: URL original (sem parâmetros); o renderer pede o tamanho certo. */
export const stockImageSchema = z
  .object({
    kind: z.literal("stock"),
    provider: z.literal("pexels"),
    url: z.string().regex(IMAGE_URL, "Imagem fora do banco permitido."),
    width: z.number().int().min(1).max(20_000),
    height: z.number().int().min(1).max(20_000),
    /** Cor média, usada como fundo enquanto a foto carrega. */
    avgColor: z.string().regex(HEX).optional(),
    credit: stockCreditSchema,
  })
  .strict()
export type StockImage = z.infer<typeof stockImageSchema>

export const stockVideoSchema = z
  .object({
    provider: z.literal("pexels"),
    url: z.string().regex(VIDEO_URL, "Vídeo fora do banco permitido."),
    width: z.number().int().min(1).max(8_000),
    height: z.number().int().min(1).max(8_000),
    /** Quadro exibido antes do vídeo e para quem prefere menos movimento. */
    poster: stockImageSchema,
    credit: stockCreditSchema,
  })
  .strict()
export type StockVideo = z.infer<typeof stockVideoSchema>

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
    video: stockVideoSchema.optional(),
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
  heroVideo?: StockVideo | undefined
  /** Foto de fundo da chamada final (camada na cor da marca). */
  ctaImage?: Photo | undefined
}

export const mediaLibrarySchema = z
  .object({
    images: z.record(z.string().max(200), photoSchema),
    heroVideo: stockVideoSchema.optional(),
    ctaImage: photoSchema.optional(),
  })
  .strict()

/** URL da foto no tamanho pedido (CDN do Pexels redimensiona e comprime). */
export function stockImageUrl(url: string, width: number): string {
  return `${url}?auto=compress&cs=tinysrgb&w=${String(Math.round(width))}`
}

export function isStockImageUrl(url: string): boolean {
  return IMAGE_URL.test(url)
}

export function isStockVideoUrl(url: string): boolean {
  return VIDEO_URL.test(url)
}
