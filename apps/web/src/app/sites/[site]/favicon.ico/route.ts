import { loadPublishedSite } from "@/lib/public-site"
import { assetUrl } from "@/lib/site-assets"

export const dynamic = "force-dynamic"

/** /favicon.ico (pedido automaticamente por navegadores e buscadores): aponta para o ícone do site. */
export async function GET(request: Request, { params }: { params: Promise<{ site: string }> }) {
  const site = await loadPublishedSite((await params).site)
  if (!site) return new Response("Not found", { status: 404 })
  const fav = site.settings.seo?.favicon
  const target = fav ? assetUrl(fav.path) : new URL("/site-icon?s=48", request.url).toString()
  return new Response(null, { status: 302, headers: { location: target, "cache-control": "public, max-age=3600" } })
}
