import { assetPublicPath } from "@leadstudio/site-schema"

/** Bucket público das imagens enviadas no editor (caminho: org/{org}/prototypes/{id}/{uuid}.ext). */
export const SITE_ASSETS_BUCKET = "site-assets"

/** URL pública de uma imagem enviada (mesma origem do Supabase, já liberada na CSP). */
export function assetUrl(path: string): string {
  return `${(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "")}${assetPublicPath(path)}`
}
