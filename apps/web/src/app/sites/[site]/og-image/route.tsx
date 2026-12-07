import { ImageResponse } from "next/og"
import { loadPublishedSite } from "@/lib/public-site"
import { siteDisplayName } from "@/lib/site-seo"

export const dynamic = "force-dynamic"

/**
 * Imagem de compartilhamento gerada (1200×630) quando o site não tem uma:
 * nome do negócio, página e cidade nas cores da marca. Aparece no WhatsApp,
 * Facebook, LinkedIn e X ao colar o link.
 */
export async function GET(request: Request, { params }: { params: Promise<{ site: string }> }) {
  const site = await loadPublishedSite((await params).site)
  if (!site) return new Response("Not found", { status: 404 })
  const doc = site.document
  const path = new URL(request.url).searchParams.get("p") ?? "/"
  const page = doc.pages.find((p) => p.path === path) ?? doc.pages[0]
  const name = siteDisplayName(doc, site.settings)
  const { primary, onPrimary, accent } = doc.theme.colors
  const b = doc.business
  const place = [b.city, b.state].filter(Boolean).join(" / ")
  const subtitle = page && page.path !== "/" ? page.title : (b.category ?? "")
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "space-between", padding: 80, background: `linear-gradient(135deg, ${primary} 0%, ${primary} 55%, ${accent} 140%)`, color: onPrimary }}>
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          <div style={{ width: 88, height: 88, borderRadius: 22, display: "flex", alignItems: "center", justifyContent: "center", background: onPrimary, color: primary, fontSize: 52, fontWeight: 700 }}>
            {name.trim().charAt(0).toUpperCase()}
          </div>
          {place ? <div style={{ fontSize: 30, opacity: 0.85 }}>{place}</div> : null}
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div style={{ fontSize: name.length > 28 ? 64 : 84, fontWeight: 700, lineHeight: 1.05, letterSpacing: -2 }}>{name}</div>
          {subtitle ? <div style={{ fontSize: 38, opacity: 0.88 }}>{subtitle}</div> : null}
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: { "cache-control": "public, max-age=3600" } },
  )
}
