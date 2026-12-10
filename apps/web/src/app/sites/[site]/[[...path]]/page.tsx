import { composeCatalogItemPage, composeContextFor, findCatalogItem, jsonLdScriptContent, localBusinessJsonLd, type SitePage } from "@leadstudio/site-schema"
import type { Metadata, Viewport } from "next"
import { headers } from "next/headers"
import { notFound, permanentRedirect } from "next/navigation"
import { SitePreview } from "@/components/prototypes/site-preview"
import { SiteIntegrations } from "@/components/sites/site-integrations"
import { SiteTracker } from "@/components/sites/site-tracker"
import { isSiteSuspended, loadPublishedSite, pagePath } from "@/lib/public-site"
import { publishedPageMetadata } from "@/lib/site-seo"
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
  const page = site.document.pages.find((p) => p.path === current) ?? catalogItemPage(site.document, current)
  return { key, site, page, current }
}

const CATALOG_ITEM_PAGE = "catalog-item"

/** Página de um item do catálogo (/catalogo/<item>), montada a partir da seção de catálogo. */
function catalogItemPage(doc: Parameters<typeof composeContextFor>[0], path: string): SitePage | undefined {
  const match = findCatalogItem(doc.pages, path)
  if (!match) return undefined
  return {
    id: CATALOG_ITEM_PAGE,
    path,
    title: match.item.name,
    seo: { title: "", description: match.item.summary },
    root: composeCatalogItemPage(composeContextFor(doc), match),
  }
}

/** Cor da barra do navegador no celular: a do fundo do site (não a do painel). */
export async function generateViewport({ params }: { params: Params }): Promise<Viewport> {
  const found = await resolve(params)
  return found ? { themeColor: found.site.document.theme.colors.background } : {}
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const found = await resolve(params)
  if (!found && (await isSiteSuspended((await params).site))) return { title: { absolute: "Site temporariamente indisponível" }, robots: { index: false, follow: false } }
  if (!found?.page) return { title: { absolute: "Página não encontrada" }, robots: { index: false, follow: false } }
  const { site, page } = found
  return publishedPageMetadata({ doc: site.document, settings: site.settings, page, base: publicSiteUrl({ slug: site.slug, primaryHost: site.primaryHost }) })
}

export default async function PublishedSitePage({ params }: { params: Params }) {
  if (!(await checkRateLimit("siteView"))) {
    return (
      <main className="grid min-h-dvh place-items-center p-6 text-center text-sm">Muitos acessos em pouco tempo. Aguarde um minuto e recarregue.</main>
    )
  }
  const found = await resolve(params)
  if (!found && (await isSiteSuspended((await params).site))) {
    // Assinatura vencida: sem conteúdo nem dados do cliente.
    return (
      <main className="grid min-h-dvh place-items-center bg-white p-6 text-center text-neutral-800">
        <div className="grid max-w-sm gap-2">
          <h1 className="text-lg font-semibold">Site temporariamente indisponível</h1>
          <p className="text-sm text-neutral-600">Este site está fora do ar no momento. Tente novamente mais tarde.</p>
        </div>
      </main>
    )
  }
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
            ...(page.id === CATALOG_ITEM_PAGE ? { anchorPage: "/" } : {}),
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
