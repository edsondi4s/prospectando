import { describe, expect, it } from "vitest"
import { stockImageSchema, stockImageUrl, stockVideoSchema, type MediaLibrary, type StockImage } from "./media"
import type { SiteNode } from "./node"
import { composeSection, type ComposeContext } from "./sections"
import { LAYOUT_DEFAULTS, type Layout } from "./tokens"

const photo = (id: number): StockImage => ({
  kind: "stock",
  provider: "pexels",
  url: `https://images.pexels.com/photos/${String(id)}/pexels-photo-${String(id)}.jpeg`,
  width: 4000,
  height: 2667,
  avgColor: "#A08060",
  credit: { name: "Ana Souza", url: "https://www.pexels.com/@ana-souza" },
})

const media: MediaLibrary = {
  images: { "Pães na bancada": photo(1), "Bolo de fubá": photo(2) },
  heroVideo: {
    provider: "pexels",
    url: "https://videos.pexels.com/video-files/856171/856171-hd_1920_1080_30fps.mp4",
    width: 1920,
    height: 1080,
    poster: photo(3),
    credit: { name: "João Lima", url: "https://www.pexels.com/@joao-lima" },
  },
  ctaImage: photo(4),
}

let i = 0
const ctx = (layout: Partial<Layout>, withMedia = true): ComposeContext => ({
  business: { name: "Padaria Sol", phone: "(11) 99999-0001" },
  paths: new Set(["/"]),
  newId: () => `m${String(++i).padStart(6, "0")}`,
  layout: { ...LAYOUT_DEFAULTS, ...layout },
  ...(withMedia ? { media } : {}),
})
const all = (n: SiteNode): SiteNode[] => [n, ...(n.children ?? []).flatMap(all)]

const HERO = {
  eyebrow: "",
  headline: "Pão de fermentação natural todo dia",
  subheadline: "Fornadas pela manhã e à tarde.",
  primaryCta: { label: "Pedir pelo WhatsApp", target: "whatsapp" as const },
  imageDescription: "Pães na bancada",
}

describe("mídia de banco licenciado", () => {
  it("aceita só URLs do Pexels", () => {
    expect(stockImageSchema.safeParse(photo(10)).success).toBe(true)
    expect(stockImageSchema.safeParse({ ...photo(10), url: "https://example.com/a.jpg" }).success).toBe(false)
    expect(stockImageSchema.safeParse({ ...photo(10), url: "https://images.pexels.com/photos/1/a.jpeg?x=<script>" }).success).toBe(false)
    expect(stockImageSchema.safeParse({ ...photo(10), credit: { name: "x", url: "javascript:alert(1)" } }).success).toBe(false)
    expect(stockVideoSchema.safeParse({ ...media.heroVideo, url: "https://player.vimeo.com/x.mp4" }).success).toBe(false)
    expect(stockImageUrl(photo(5).url, 800)).toBe("https://images.pexels.com/photos/5/pexels-photo-5.jpeg?auto=compress&cs=tinysrgb&w=800")
  })

  it("hero imersivo: foto e vídeo de fundo, texto nos tons base (o renderer clareia)", () => {
    const hero = composeSection("hero", HERO, ctx({ hero: "immersive" }), true)
    expect(hero.type === "section" ? hero.props.backdrop : undefined).toMatchObject({ overlay: "dark", image: { url: photo(1).url }, video: { width: 1920 } })
    expect(all(hero).some((n) => n.type === "image")).toBe(false)
    expect(all(hero).find((n) => n.type === "heading")?.style?.base.color).toBe("text")
  })

  it("hero imersivo sem mídia vira centered com placeholder", () => {
    const hero = composeSection("hero", HERO, ctx({ hero: "immersive" }, false), true)
    expect(hero.type === "section" ? hero.props.backdrop : "x").toBeUndefined()
    const image = all(hero).find((n) => n.type === "image")
    expect(image?.type === "image" ? image.props.source.kind : null).toBe("placeholder")
  })

  it("imagens e galeria usam a foto resolvida pela descrição; itens animam em sequência", () => {
    const hero = composeSection("hero", HERO, ctx({ hero: "split" }))
    const image = all(hero).find((n) => n.type === "image")
    expect(image?.type === "image" ? image.props.source : null).toMatchObject({ kind: "stock", provider: "pexels" })
    const gallery = composeSection("gallery", { heading: "Galeria", images: [{ description: "Bolo de fubá" }, { description: "Café" }, { description: "Pães na bancada" }] }, ctx({}))
    const g = all(gallery).find((n) => n.type === "gallery")
    expect(g?.type === "gallery" ? g.props.images.map((x) => x.source.kind) : []).toEqual(["stock", "placeholder", "stock"])
    const services = composeSection("services", {
      heading: "Serviços",
      intro: "",
      items: [
        { title: "Pães", description: "Fermentação natural.", icon: "coffee" as const },
        { title: "Bolos", description: "Encomendas.", icon: "heart" as const },
        { title: "Café", description: "Moído na hora.", icon: "coffee" as const },
      ],
    }, ctx({}))
    const delays = all(services).filter((n) => n.animation && n.type === "stack" && n.style?.base.paddingX).map((n) => n.animation?.delayMs)
    expect(delays).toEqual([0, 90, 180])
  })

  it("chamada final usa foto de fundo com camada da marca", () => {
    const cta = composeSection("cta", { headline: "Peça hoje", text: "Encomendas pelo WhatsApp.", cta: { label: "Pedir", target: "whatsapp" as const } }, ctx({}))
    expect(cta.type === "section" ? cta.props.backdrop?.overlay : null).toBe("brand")
  })
})
