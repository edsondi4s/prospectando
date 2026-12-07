import type { SiteDocument, SitePage, SiteSettings } from "@leadstudio/site-schema"
import type { Metadata } from "next"
import { assetUrl } from "./site-assets"

/**
 * Metadados de SEO do site publicado (título, descrição, canônico, Open
 * Graph, Twitter, ícones, manifesto). Funções puras para poder testar sem
 * banco nem Next.
 */

type Business = SiteDocument["business"]

/** Descrição de reserva (busca e redes sociais) quando nem a página nem o site têm uma. */
export function fallbackDescription(business: Business): string {
  const place = business.city ? ` em ${business.city}${business.state ? `/${business.state}` : ""}` : ""
  return `${business.name}${business.category ? `: ${business.category}` : ""}${place}. Veja serviços, horários e fale direto pelo site.`
}

export function siteDisplayName(doc: SiteDocument, settings: SiteSettings): string {
  return settings.seo?.siteName || doc.business.name
}

/** Descrição da página: a própria, a padrão do site ou a gerada pelos dados do negócio. */
export function pageDescription(doc: SiteDocument, settings: SiteSettings, page: SitePage): string {
  return page.seo.description || settings.seo?.description || fallbackDescription(doc.business)
}

/**
 * Título da página no Google: o título SEO, ou "Página · Site" (a página
 * inicial usa só o nome do site).
 */
export function pageTitle(doc: SiteDocument, settings: SiteSettings, page: SitePage): string {
  if (page.seo.title) return page.seo.title
  const name = siteDisplayName(doc, settings)
  return page.path === "/" ? name : `${page.title} · ${name}`
}

/** Imagem de compartilhamento: enviada, por link ou a gerada com a marca (rota /og-image). */
export function socialImage(settings: SiteSettings, page: SitePage): { url: string; width: number; height: number; generated: boolean } {
  const asset = settings.seo?.ogImageAsset
  if (asset) return { url: assetUrl(asset.path), width: asset.width, height: asset.height, generated: false }
  if (settings.seo?.ogImage) return { url: settings.seo.ogImage, width: 1200, height: 630, generated: false }
  const q = page.path === "/" ? "" : `?p=${encodeURIComponent(page.path)}`
  return { url: `/og-image${q}`, width: 1200, height: 630, generated: true }
}

/** Ícones: o favicon enviado ou o gerado (inicial na cor da marca, rota /site-icon). */
export function siteIcons(settings: SiteSettings): NonNullable<Metadata["icons"]> {
  const fav = settings.seo?.favicon
  if (fav) {
    const url = assetUrl(fav.path)
    const type = fav.path.endsWith(".png") ? "image/png" : fav.path.endsWith(".webp") ? "image/webp" : "image/jpeg"
    return { icon: [{ url, type }], shortcut: [{ url }], apple: [{ url }] }
  }
  return {
    icon: [
      { url: "/site-icon?s=32", sizes: "32x32", type: "image/png" },
      { url: "/site-icon?s=192", sizes: "192x192", type: "image/png" },
    ],
    shortcut: [{ url: "/favicon.ico" }],
    apple: [{ url: "/site-icon?s=180", sizes: "180x180", type: "image/png" }],
  }
}

/** Metadados completos de uma página publicada. */
export function publishedPageMetadata(input: { doc: SiteDocument; settings: SiteSettings; page: SitePage; base: string | null }): Metadata {
  const { doc, settings, page, base } = input
  const seo = settings.seo
  const siteName = siteDisplayName(doc, settings)
  const title = pageTitle(doc, settings, page)
  const description = pageDescription(doc, settings, page)
  const url = base ? `${base}${page.path === "/" ? "" : page.path}` : undefined
  const image = socialImage(settings, page)
  const noindex = seo?.noindex === true || page.seo.noindex === true
  return {
    ...(base ? { metadataBase: new URL(base) } : {}),
    title: { absolute: title },
    description,
    applicationName: siteName,
    ...(url ? { alternates: { canonical: url } } : {}),
    robots: noindex
      ? { index: false, follow: false }
      : { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 } },
    icons: siteIcons(settings),
    manifest: "/manifest.webmanifest",
    openGraph: {
      type: "website",
      siteName,
      title,
      description,
      locale: doc.language.replace("-", "_"),
      ...(url ? { url } : {}),
      images: [{ url: image.url, width: image.width, height: image.height, alt: siteName }],
    },
    twitter: { card: "summary_large_image", title, description, images: [image.url] },
    formatDetection: { telephone: false },
    ...(seo?.googleVerification ? { verification: { google: seo.googleVerification } } : {}),
  }
}

/** Manifesto (atalho na tela inicial do celular). */
export function siteManifest(doc: SiteDocument, settings: SiteSettings): Record<string, unknown> {
  const name = siteDisplayName(doc, settings)
  const fav = settings.seo?.favicon
  const icons = fav
    ? [{ src: assetUrl(fav.path), sizes: `${String(fav.width)}x${String(fav.height)}`, type: fav.path.endsWith(".png") ? "image/png" : fav.path.endsWith(".webp") ? "image/webp" : "image/jpeg" }]
    : [192, 512].map((s) => ({ src: `/site-icon?s=${String(s)}`, sizes: `${String(s)}x${String(s)}`, type: "image/png" }))
  return {
    name,
    short_name: name.length > 12 ? (name.split(/\s+/)[0] ?? name).slice(0, 12) : name,
    description: settings.seo?.description || fallbackDescription(doc.business),
    lang: doc.language,
    start_url: "/",
    scope: "/",
    display: "browser",
    background_color: doc.theme.colors.background,
    theme_color: doc.theme.colors.background,
    icons,
  }
}
