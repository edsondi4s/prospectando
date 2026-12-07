import { buildStarterSite, parseSiteSettings, type SiteSettings } from "@leadstudio/site-schema"
import { describe, expect, it } from "vitest"
import { fallbackDescription, pageDescription, pageTitle, publishedPageMetadata, siteIcons, siteManifest, socialImage } from "./site-seo"

const doc = buildStarterSite({ name: "Padaria Sol", category: "Padaria", phone_display: "(85) 99999-0000", city: "Fortaleza", state: "CE" })
const home = { ...doc.pages[0]!, path: "/", seo: { title: "", description: "" } }
const inner = { ...home, id: "pgabout", path: "/sobre", title: "Sobre" }
const ASSET = "org/11111111-1111-4111-8111-111111111111/prototypes/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333.webp"

describe("site-seo", () => {
  it("título: SEO da página, nome do site na inicial e 'Página · Site' nas demais", () => {
    expect(pageTitle(doc, {}, home)).toBe("Padaria Sol")
    expect(pageTitle(doc, { seo: { siteName: "Sol Pães" } }, inner)).toBe("Sobre · Sol Pães")
    expect(pageTitle(doc, {}, { ...inner, seo: { title: "Nossa história", description: "" } })).toBe("Nossa história")
  })

  it("descrição: da página, padrão do site ou gerada com os dados do negócio", () => {
    expect(fallbackDescription(doc.business)).toContain("Padaria Sol: Padaria em Fortaleza/CE")
    expect(pageDescription(doc, {}, home)).toBe(fallbackDescription(doc.business))
    expect(pageDescription(doc, { seo: { description: "Pães artesanais." } }, home)).toBe("Pães artesanais.")
    expect(pageDescription(doc, { seo: { description: "Pães artesanais." } }, { ...home, seo: { title: "", description: "Própria." } })).toBe("Própria.")
  })

  it("imagem social: enviada > link > gerada por página", () => {
    expect(socialImage({}, home)).toMatchObject({ url: "/og-image", generated: true })
    expect(socialImage({}, inner).url).toBe("/og-image?p=%2Fsobre")
    expect(socialImage({ seo: { ogImage: "https://cdn.exemplo.com/og.png" } }, home)).toMatchObject({ url: "https://cdn.exemplo.com/og.png", generated: false })
    const withAsset: SiteSettings = { seo: { ogImage: "https://cdn.exemplo.com/og.png", ogImageAsset: { path: ASSET, width: 1200, height: 630 } } }
    expect(socialImage(withAsset, home).url).toContain(ASSET)
  })

  it("ícones: enviado ou gerado com a marca", () => {
    expect(JSON.stringify(siteIcons({}))).toContain("/site-icon?s=32")
    const icons = siteIcons({ seo: { favicon: { path: ASSET, width: 512, height: 512 } } })
    expect(JSON.stringify(icons)).toContain(ASSET)
    expect(JSON.stringify(icons)).toContain("image/webp")
  })

  it("metadados: canônico, Open Graph, Twitter, robots e verificação", () => {
    const m = publishedPageMetadata({ doc, settings: { seo: { googleVerification: "abcdefghijkl" } }, page: inner, base: "https://padariasol.com.br" })
    expect(m.alternates?.canonical).toBe("https://padariasol.com.br/sobre")
    expect(m.robots).toMatchObject({ index: true })
    expect(m.twitter).toMatchObject({ card: "summary_large_image" })
    expect(m.verification).toEqual({ google: "abcdefghijkl" })
    expect(m.manifest).toBe("/manifest.webmanifest")
    expect(publishedPageMetadata({ doc, settings: {}, page: { ...inner, seo: { title: "", description: "", noindex: true } }, base: null }).robots).toEqual({ index: false, follow: false })
    expect(publishedPageMetadata({ doc, settings: { seo: { noindex: true } }, page: home, base: null }).robots).toEqual({ index: false, follow: false })
  })

  it("manifesto com nome curto, cores e ícones", () => {
    const m = siteManifest(doc, {})
    expect(m).toMatchObject({ name: "Padaria Sol", short_name: "Padaria Sol", start_url: "/", lang: doc.language })
    expect(JSON.stringify(m.icons)).toContain("/site-icon?s=512")
  })

  it("configurações: favicon e imagem social só com caminho de imagem enviada", () => {
    expect(parseSiteSettings({ seo: { favicon: { path: ASSET, width: 512, height: 512 } } }).seo?.favicon?.path).toBe(ASSET)
    expect(parseSiteSettings({ seo: { favicon: { path: "https://evil.example/x.png", width: 1, height: 1 } } })).toEqual({})
    expect(parseSiteSettings({ seo: { description: "  Pães artesanais.  " } })).toEqual({ seo: { description: "Pães artesanais." } })
  })
})
