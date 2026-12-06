import { jsonLdScriptContent, localBusinessJsonLd } from "@leadstudio/site-schema"
import type { Metadata, Viewport } from "next"
import { headers } from "next/headers"
import { notFound, permanentRedirect } from "next/navigation"
import { SitePreview } from "@/components/prototypes/site-preview"
import { SiteIntegrations } from "@/components/sites/site-integrations"
import { SiteTracker } from "@/components/sites/site-tracker"
import { loadPublishedSite, pagePath } from "@/lib/public-site"
import { checkRateLimit } from "@/lib/rate-limit"
import { parseSiteKey, publicSiteUrl } from "@/lib/site-host"

/**
 * Site publicado (chega aqui pelo subdomínio ou domínio do cliente — ver
 * src/proxy.ts). Mostra a versão publicada, nunca o rascunho do editor.
 */
export const dynamic = "force-dynamic"

type Params = Promise<{ site: string; path?: string[] }>

async function resolve(params: Params) {
  const { site: key, path } = await params
  const site = await loadPublishedSite(key)
  if (!site) return null
  const current = pagePath(path)
  const page = site.document.pages.find((p) => p.path === current)
  return { key, site, page, current }
}

/** Descrição de reserva (busca e redes sociais) quando a página não tem uma. */
function fallbackDescription(business: { name: string; category?: string | undefined; city?: string | undefined; state?: string | undefined }): string {
  const place = business.city ? ` em ${business.city}${business.state ? `/${business.state}` : ""}` : ""
  return `${business.name}${business.category ? `: ${business.category}` : ""}${place}. Veja serviços, horários e fale direto pelo site.`
}

/** Cor da barra do navegador no celular: a do fundo do site (não a do painel). */
export async function generateViewport({ params }: { params: Params }): Promise<Viewport> {
  const found = await resolve(params)
  return found ? { themeColor: found.site.document.theme.colors.background } : {}
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const found = await resolve(params)
  if (!found?.page) return { title: { absolute: "Página não encontrada" }, robots: { index: false, follow: false } }
  const { site, page, current } = found
  const base = publicSiteUrl({ slug: site.slug, primaryHost: site.primaryHost })
  const seo = site.settings.seo
  const siteName = seo?.siteName || site.document.business.name
  const url = base ? `${base}${current === "/" ? "" : current}` : undefined
  const description = page.seo.description || fallbackDescription(site.document.business)
  return {
    ...(base ? { metadataBase: new URL(base) } : {}),
    title: { absolute: page.seo.title || siteName },
    description,
    ...(url ? { alternates: { canonical: url } } : {}),
    robots: seo?.noindex ? { index: false, follow: false } : { index: true, follow: true },
    openGraph: {
      type: "website",
      siteName,
      title: page.seo.title || siteName,
      description,
      locale: site.document.language.replace("-", "_"),
      ...(url ? { url } : {}),
      ...(seo?.ogImage ? { images: [{ url: seo.ogImage }] } : {}),
    },
    twitter: {
      card: seo?.ogImage ? "summary_large_image" : "summary",
      title: page.seo.title || siteName,
      description,
      ...(seo?.ogImage ? { images: [seo.ogImage] } : {}),
    },
    ...(seo?.googleVerification ? { verification: { google: seo.googleVerification } } : {}),
  }
}

export default async function PublishedSitePage({ params }: { params: Params }) {
  if (!(await checkRateLimit("siteView"))) {
    return (
      <main className="grid min-h-dvh place-items-center p-6 text-center text-sm">Muitos acessos em pouco tempo. Aguarde um minuto e recarregue.</main>
    )
  }
  const found = await resolve(params)
  if (!found?.page) notFound()
  const { key, site, page, current } = found
  // Com domínio próprio ativo, o subdomínio redireciona para ele (um endereço só para o Google).
  if (site.primaryHost && parseSiteKey(key)?.slug) permanentRedirect(`https://${site.primaryHost}${current === "/" ? "" : current}`)

  const nonce = (await headers()).get("x-nonce") ?? undefined
  const doc = site.document
  const base = publicSiteUrl({ slug: site.slug, primaryHost: site.primaryHost })
  const performance = site.settings.performance
  return (
    <>
      <SiteIntegrations nonce={nonce} integrations={site.integrations} scripts={site.scripts} placement="head" />
      {site.settings.seo?.structuredData !== false ? (
        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: jsonLdScriptContent(localBusinessJsonLd(doc, site.settings, base ?? undefined)) }}
        />
      ) : null}
      {/* O <html> é pt-BR; sites em outro idioma declaram o seu (leitores de tela e tradução). */}
      <div lang={doc.language === "pt-BR" ? undefined : doc.language}>
        <SitePreview
          theme={doc.theme}
          header={doc.globals.header}
          footer={doc.globals.footer}
          root={page.root}
          mode={{
            interactive: true,
            pageHref: (path) => path,
            reduceMotion: performance?.reduceMotion === true,
            disableHeroVideo: performance?.disableHeroVideo === true,
          }}
        />
      </div>
      <SiteTracker siteId={site.siteId} />
      <SiteIntegrations nonce={nonce} integrations={[]} scripts={site.scripts} placement="body_end" />
    </>
  )
}
