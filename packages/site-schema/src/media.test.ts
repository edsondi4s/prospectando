import { describe, expect, it } from "vitest"
import { backdropSchema, heroVideoSchema, parseYouTubeUrl, pixabayMirrorPath, stockImageSchema, stockImageUrl, stockMirrorUrl, stockVideoSchema, stockVideoUrl, youtubeEmbedUrl, type MediaLibrary, type StockImage } from "./media"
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

  it("Unsplash: CDN do Unsplash com ixid, crédito com UTM; redimensiona com w/q", () => {
    const unsplash: StockImage = {
      kind: "stock",
      provider: "unsplash",
      url: "https://images.unsplash.com/photo-1509440159596-0249088772ff?ixid=M3wxMjA3fDB8MXxzZWFyY2h8MXx8YnJlYWR8ZW58MHx8fHwxNzAwMDAwMDAwfDA",
      width: 5000,
      height: 3333,
      credit: { name: "Ana", url: "https://unsplash.com/@ana?utm_source=leadstudio&utm_medium=referral" },
    }
    expect(stockImageSchema.safeParse(unsplash).success).toBe(true)
    // Crédito sem UTM, crédito de outro banco ou host errado: recusado.
    expect(stockImageSchema.safeParse({ ...unsplash, credit: { name: "Ana", url: "https://unsplash.com/@ana" } }).success).toBe(false)
    expect(stockImageSchema.safeParse({ ...unsplash, credit: { name: "Ana", url: "https://www.pexels.com/@ana" } }).success).toBe(false)
    expect(stockImageSchema.safeParse({ ...unsplash, url: "https://plus.unsplash.com/premium_photo-1?ixid=x" }).success).toBe(false)
    expect(stockImageSchema.safeParse({ ...photo(1), provider: "unsplash" }).success).toBe(false)
    expect(stockImageUrl(unsplash.url, 800)).toBe(`${unsplash.url}&w=800&q=75&fit=max&auto=format`)
  })

  it("Pixabay: só a cópia no Storage da organização (nunca o link do Pixabay)", () => {
    const org = "0b9c2c51-4a0e-4b7a-9d55-2f1b6c1e7a10"
    const poster: StockImage = {
      kind: "stock",
      provider: "pixabay",
      url: stockMirrorUrl(pixabayMirrorPath(org, "poster", 42, "jpg")),
      width: 1280,
      height: 720,
      credit: { name: "Bia", url: "https://pixabay.com/users/bia-123/" },
    }
    expect(stockImageSchema.safeParse(poster).success).toBe(true)
    expect(stockImageSchema.safeParse({ ...poster, url: "https://pixabay.com/get/abc.jpg" }).success).toBe(false)
    expect(stockImageSchema.safeParse({ ...poster, url: "https://cdn.pixabay.com/photo/2020/01/01/x.jpg" }).success).toBe(false)
    expect(stockImageSchema.safeParse({ ...poster, url: `/storage/v1/object/public/site-assets/org/${org}/pixabay/photo-1.jpg` }).success).toBe(false)
    const video = { provider: "pixabay" as const, url: stockMirrorUrl(pixabayMirrorPath(org, "video", 42, "mp4")), width: 1280, height: 720, poster, credit: poster.credit }
    expect(stockVideoSchema.safeParse(video).success).toBe(true)
    expect(stockVideoSchema.safeParse({ ...video, url: "https://cdn.pixabay.com/video/2020/01/01/x.mp4" }).success).toBe(false)
    // Pôster de outro banco não combina com o vídeo.
    expect(stockVideoSchema.safeParse({ ...video, poster: photo(1) }).success).toBe(false)
    expect(stockImageUrl(poster.url, 800, "https://abc.supabase.co/")).toBe(`https://abc.supabase.co${poster.url}`)
    expect(stockVideoUrl(video.url, "https://abc.supabase.co")).toBe(`https://abc.supabase.co${video.url}`)
  })

  it("hero imersivo: foto e vídeo de fundo, texto nos tons base (o renderer clareia)", () => {
    const hero = composeSection("hero", HERO, ctx({ hero: "immersive" }), true)
    expect(hero.type === "section" ? hero.props.backdrop : undefined).toMatchObject({ overlay: "dark", image: { url: photo(1).url }, video: { width: 1920 } })
    expect(all(hero).some((n) => n.type === "image")).toBe(false)
    expect(all(hero).find((n) => n.type === "heading")?.style?.base.color).toBe("text")
  })

  it("hero com foto de fundo sem mídia mantém o fundo (degradê da marca) e não inventa imagem", () => {
    const hero = composeSection("hero", HERO, ctx({ hero: "immersive" }, false), true)
    expect(hero.type === "section" ? hero.props.backdrop : "x").toEqual({ overlay: "dark" })
    expect(all(hero).some((n) => n.type === "image")).toBe(false)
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

describe("vídeo do YouTube", () => {
  const ID = "dQw4w9WgXcQ"
  it.each([
    [`https://www.youtube.com/watch?v=${ID}`, undefined],
    [`youtube.com/watch?v=${ID}&list=PL123&t=90`, 90],
    [`https://youtu.be/${ID}?t=1m30s`, 90],
    [`https://m.youtube.com/shorts/${ID}`, undefined],
    [`https://www.youtube.com/embed/${ID}?start=12`, 12],
    [`https://www.youtube-nocookie.com/embed/${ID}`, undefined],
    [`https://www.youtube.com/live/${ID}`, undefined],
    [` ${ID} `, undefined],
  ])("lê %s", (url, start) => {
    expect(parseYouTubeUrl(url)).toEqual({ provider: "youtube", id: ID, ...(start ? { start } : {}) })
  })

  it.each([
    "https://vimeo.com/123456",
    `https://evil.example/watch?v=${ID}`,
    `https://youtube.com.evil.example/watch?v=${ID}`,
    `javascript:alert('${ID}')`,
    "https://www.youtube.com/watch?v=curto",
    "https://www.youtube.com/@canal",
    "",
  ])("recusa %s", (url) => {
    expect(parseYouTubeUrl(url)).toBeNull()
  })

  it("monta o player sem cookies, mudo e em loop", () => {
    const src = youtubeEmbedUrl({ provider: "youtube", id: ID, start: 30 })
    const url = new URL(src)
    expect(url.origin).toBe("https://www.youtube-nocookie.com")
    expect(url.pathname).toBe(`/embed/${ID}`)
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ autoplay: "1", mute: "1", loop: "1", playlist: ID, controls: "0", start: "30" })
  })

  it("o schema aceita o vídeo do YouTube e recusa ID ou campos estranhos", () => {
    expect(heroVideoSchema.safeParse({ provider: "youtube", id: ID }).success).toBe(true)
    expect(heroVideoSchema.safeParse({ provider: "youtube", id: "../x" }).success).toBe(false)
    expect(heroVideoSchema.safeParse({ provider: "youtube", id: ID, url: "https://evil.example" }).success).toBe(false)
    expect(backdropSchema.safeParse({ overlay: "dark", video: { provider: "youtube", id: ID, start: 10 } }).success).toBe(true)
  })
})
