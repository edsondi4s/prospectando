import { catalogItemPaths } from "@leadstudio/site-schema"
import { loadPublishedSite } from "@/lib/public-site"
import { publicSiteUrl } from "@/lib/site-host"

export const dynamic = "force-dynamic"

const escape = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")

/** Sitemap com as páginas da versão publicada. */
export async function GET(_request: Request, { params }: { params: Promise<{ site: string }> }) {
  const site = await loadPublishedSite((await params).site)
  const base = site ? publicSiteUrl({ slug: site.slug, primaryHost: site.primaryHost }) : null
  if (!site || !base || site.settings.seo?.noindex) return new Response("Not found", { status: 404 })
  const lastmod = site.publishedAt.slice(0, 10)
  const urls = site.document.pages
    .filter((p) => !p.seo.noindex)
    .map((p) => `  <url><loc>${escape(`${base}${p.path === "/" ? "/" : p.path}`)}</loc><lastmod>${lastmod}</lastmod><priority>${p.path === "/" ? "1.0" : "0.7"}</priority></url>`)
    .concat(catalogItemPaths(site.document.pages).map((path) => `  <url><loc>${escape(`${base}${path}`)}</loc><lastmod>${lastmod}</lastmod><priority>0.6</priority></url>`))
    .join("\n")
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`
  return new Response(xml, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "public, max-age=300" } })
}
