import { assetPublicPath, stockImageUrl, stockVideoUrl } from "@leadstudio/site-schema"

/** Bucket público das imagens enviadas no editor (caminho: org/{org}/prototypes/{id}/{uuid}.ext). */
export const SITE_ASSETS_BUCKET = "site-assets"

/** URL pública de uma imagem enviada (mesma origem do Supabase, já liberada na CSP). */
export function assetUrl(path: string): string {
  return `${(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "")}${assetPublicPath(path)}`
}

const SUPABASE_BASE = () => (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "")

/** URL de uma foto de banco no tamanho pedido (cópias antigas do Pixabay vêm do Supabase). */
export function stockSrc(url: string, width: number): string {
  return stockImageUrl(url, width, SUPABASE_BASE())
}

/** URL de um vídeo de banco (cópias antigas do Pixabay vêm do Supabase). */
export function stockVideoSrc(url: string): string {
  return stockVideoUrl(url, SUPABASE_BASE())
}
