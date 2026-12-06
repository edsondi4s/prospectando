import { SITE_SLUG } from "./site-host"

const RESERVED = new Set(["www", "app", "api", "admin", "painel", "mail", "email", "smtp", "ftp", "static", "assets", "cdn", "status", "docs", "help", "ajuda", "suporte", "support", "login", "auth", "dashboard", "leadstudio", "ns1", "ns2", "test"])

/** Endereço sugerido a partir do nome do negócio (sem acento, minúsculo, com hífen). */
export function suggestSiteSlug(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/&/g, " e ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "")
  const slug = base.length >= 3 ? base : `site-${base || "novo"}`
  return RESERVED.has(slug) ? `${slug}-site` : slug
}

/** Mesmas regras do banco (prototypes_site_slug_format + reservados). */
export function isValidSiteSlug(slug: string): boolean {
  return SITE_SLUG.test(slug) && !RESERVED.has(slug)
}
