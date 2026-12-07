import { ImageResponse } from "next/og"
import { loadPublishedSite } from "@/lib/public-site"
import { assetUrl } from "@/lib/site-assets"

export const dynamic = "force-dynamic"

const SIZES = new Set([32, 48, 180, 192, 512])

/**
 * Ícone do site publicado (favicon, atalho do celular): o enviado nas
 * configurações (redireciona para ele) ou um gerado com a inicial do nome na
 * cor da marca.
 */
export async function GET(request: Request, { params }: { params: Promise<{ site: string }> }) {
  const site = await loadPublishedSite((await params).site)
  if (!site) return new Response("Not found", { status: 404 })
  const fav = site.settings.seo?.favicon
  if (fav) return Response.redirect(assetUrl(fav.path), 302)
  const asked = Number(new URL(request.url).searchParams.get("s") ?? "32")
  const size = SIZES.has(asked) ? asked : 32
  const { primary, onPrimary } = site.document.theme.colors
  const initial = (site.settings.seo?.siteName || site.document.business.name).trim().charAt(0).toUpperCase() || "•"
  // Ícone do iPhone (180) não aceita transparência: quadrado cheio; os outros, cantos arredondados.
  const radius = size === 180 ? 0 : Math.round(size * 0.22)
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: primary, color: onPrimary, borderRadius: radius, fontSize: Math.round(size * 0.62), fontWeight: 700 }}>
        {initial}
      </div>
    ),
    { width: size, height: size, headers: { "cache-control": "public, max-age=3600" } },
  )
}
