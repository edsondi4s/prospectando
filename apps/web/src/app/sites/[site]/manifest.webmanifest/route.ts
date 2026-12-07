import { loadPublishedSite } from "@/lib/public-site"
import { siteManifest } from "@/lib/site-seo"

export const dynamic = "force-dynamic"

/** Manifesto do site publicado (nome e ícone ao adicionar à tela inicial do celular). */
export async function GET(_request: Request, { params }: { params: Promise<{ site: string }> }) {
  const site = await loadPublishedSite((await params).site)
  if (!site) return new Response("Not found", { status: 404 })
  return new Response(JSON.stringify(siteManifest(site.document, site.settings)), {
    headers: { "content-type": "application/manifest+json; charset=utf-8", "cache-control": "public, max-age=300" },
  })
}
