import { loadPublishedSite } from "@/lib/public-site"
import { publicSiteUrl } from "@/lib/site-host"

export const dynamic = "force-dynamic"

/** robots.txt do site publicado (bloqueia tudo se o site estiver marcado como não indexável). */
export async function GET(_request: Request, { params }: { params: Promise<{ site: string }> }) {
  const site = await loadPublishedSite((await params).site)
  if (!site) return new Response("Not found", { status: 404 })
  const base = publicSiteUrl({ slug: site.slug, primaryHost: site.primaryHost })
  const body = site.settings.seo?.noindex
    ? "User-agent: *\nDisallow: /\n"
    : `User-agent: *\nAllow: /\nDisallow: /ls-collect\n${base ? `\nSitemap: ${base}/sitemap.xml\n` : ""}`
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300" } })
}
