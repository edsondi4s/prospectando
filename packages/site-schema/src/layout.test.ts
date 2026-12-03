import { describe, expect, it } from "vitest"
import { composeHeader, composeSection, type ComposeContext } from "./sections"
import { LAYOUT_DEFAULTS, themeSchema, type Layout } from "./tokens"
import type { SiteNode } from "./node"

let i = 0
const ctx = (layout?: Partial<Layout>): ComposeContext => ({
  business: { name: "Padaria Sol", phone: "(11) 99999-0001" },
  paths: new Set(["/"]),
  newId: () => `n${String(++i).padStart(6, "0")}`,
  layout: layout ? { ...LAYOUT_DEFAULTS, ...layout } : undefined,
})

const all = (n: SiteNode): SiteNode[] => [n, ...(n.children ?? []).flatMap(all)]
const types = (n: SiteNode) => all(n).map((x) => x.type)

const HERO = {
  eyebrow: "São Paulo",
  headline: "Pão de fermentação natural todo dia",
  subheadline: "Fornadas pela manhã e à tarde.",
  primaryCta: { label: "Pedir pelo WhatsApp", target: "whatsapp" as const },
  imageDescription: "Pães na bancada",
}
const FEATURES = {
  heading: "O que fazemos",
  intro: "",
  items: [
    { title: "Pães", description: "Fermentação natural.", icon: "coffee" as const },
    { title: "Bolos", description: "Encomendas para festas.", icon: "heart" as const },
  ],
}

describe("layout das seções", () => {
  it("banner: faixa na cor principal, sem imagem, textos em onPrimary", () => {
    const hero = composeSection("hero", HERO, ctx({ hero: "banner" }), true)
    expect(hero.style?.base.background).toBe("primary")
    expect(types(hero)).not.toContain("image")
    const h1 = all(hero).find((n) => n.type === "heading")
    expect(h1?.style?.base.color).toBe("onPrimary")
  })

  it("split-reverse põe a imagem antes do texto; centered usa imagem larga", () => {
    const grid = composeSection("hero", HERO, ctx({ hero: "split-reverse" })).children?.[0]?.children?.[0]
    expect(grid?.children?.[0]?.type).toBe("image")
    const centered = composeSection("hero", HERO, ctx({ hero: "centered" }))
    const image = all(centered).find((n) => n.type === "image")
    expect(image && image.type === "image" ? image.props.aspectRatio : null).toBe("16:9")
  })

  it("features em lista não usa cards; cards preenchidos usam onPrimary", () => {
    const list = composeSection("services", FEATURES, ctx({ features: "list" }))
    expect(all(list).some((n) => n.style?.base.border || n.style?.base.radius)).toBe(false)
    const filled = composeSection("services", FEATURES, ctx({ cards: "filled" }))
    const card = all(filled).find((n) => n.type === "stack" && n.style?.base.background === "primary")
    expect(card).toBeDefined()
    expect(all(card as SiteNode).find((n) => n.type === "heading")?.style?.base.color).toBe("onPrimary")
  })

  it("ritmo uniforme deixa todas as seções no fundo; cabeçalho na cor da marca", () => {
    const about = composeSection("about", { heading: "Sobre", paragraphs: ["Texto"], highlights: [], imageDescription: "Foto" }, ctx({ rhythm: "uniform", about: "text-only" }))
    expect(about.style?.base.background).toBe("background")
    expect(types(about)).not.toContain("image")
    const header = composeHeader(ctx({ header: "brand" }), [], undefined)
    expect(header.style?.base).toMatchObject({ background: "primary", color: "onPrimary" })
  })

  it("sem layout, mantém a composição padrão; tema aceita documentos antigos", () => {
    const hero = composeSection("hero", HERO, ctx())
    expect(hero.style?.base.background).toBe("background")
    const theme = {
      colors: Object.fromEntries(["background", "surface", "text", "mutedText", "primary", "onPrimary", "secondary", "onSecondary", "accent", "border"].map((k) => [k, "#123456"])),
      typography: { heading: "inter", body: "inter", scale: "normal" },
      radius: "md",
      spacing: "normal",
      shadows: "none",
    }
    expect(themeSchema.safeParse(theme).success).toBe(true)
    expect(themeSchema.safeParse({ ...theme, layout: { ...LAYOUT_DEFAULTS, hero: "outro" } }).success).toBe(false)
  })
})
