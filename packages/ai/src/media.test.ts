import { describe, expect, it } from "vitest"
import type { Photo } from "@leadstudio/site-schema"
import { MediaError, PexelsClient, resolveMedia, toStockImage, toStockVideo } from "./media"

/** URL da foto do banco licenciado (fotos enviadas não têm URL própria). */
const stockUrl = (p: Photo | undefined) => (p?.kind === "stock" ? p.url : undefined)

const photo = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  width: 4000,
  height: 2667,
  url: `https://www.pexels.com/photo/pao-${String(id)}/`,
  photographer: "Ana Souza",
  photographer_url: "https://www.pexels.com/@ana-souza",
  avg_color: "#A08060",
  src: { original: `https://images.pexels.com/photos/${String(id)}/pexels-photo-${String(id)}.jpeg`, large2x: "x" },
  ...extra,
})

const video = (id: number, files: { width: number; link: string; file_type?: string }[]) => ({
  id,
  width: 1920,
  height: 1080,
  duration: 15,
  url: `https://www.pexels.com/video/padeiro-${String(id)}/`,
  image: `https://images.pexels.com/videos/${String(id)}/free-video-${String(id)}.jpg?auto=compress&cs=tinysrgb&fit=crop&h=630&w=1200`,
  user: { name: "João Lima", url: "https://www.pexels.com/@joao-lima" },
  video_files: files.map((f) => ({ quality: "hd", file_type: "video/mp4", height: Math.round((f.width * 9) / 16), ...f })),
})

function fakeFetch(handler: (url: URL) => { status?: number; body: unknown }) {
  const calls: { url: URL; auth: string | null }[] = []
  const fn = ((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url)
    calls.push({ url, auth: new Headers(init?.headers).get("authorization") })
    const r = handler(url)
    return Promise.resolve(new Response(JSON.stringify(r.body), { status: r.status ?? 200, headers: { "content-type": "application/json" } }))
  }) as typeof fetch
  return { fn, calls }
}

describe("Pexels", () => {
  it("converte fotos e descarta URLs fora do banco permitido", () => {
    expect(toStockImage(photo(1))).toMatchObject({ kind: "stock", url: "https://images.pexels.com/photos/1/pexels-photo-1.jpeg", avgColor: "#A08060" })
    expect(toStockImage(photo(2, { src: { original: "https://evil.example/x.jpeg" } }))).toBeNull()
    expect(toStockImage(photo(3, { photographer_url: "javascript:alert(1)" }))?.credit.url).toBe("https://www.pexels.com/photo/pao-3/")
  })

  it("escolhe o MP4 HD de até 1920 px e ignora links de outros hosts", () => {
    const v = toStockVideo(video(9, [
      { width: 3840, link: "https://videos.pexels.com/video-files/9/9-uhd_3840_2160_25fps.mp4" },
      { width: 1920, link: "https://videos.pexels.com/video-files/9/9-hd_1920_1080_25fps.mp4" },
      { width: 1280, link: "https://player.vimeo.com/external/9.hd.mp4" },
    ]))
    expect(v?.url).toBe("https://videos.pexels.com/video-files/9/9-hd_1920_1080_25fps.mp4")
    expect(v?.poster.url).toBe("https://images.pexels.com/videos/9/free-video-9.jpg")
    expect(toStockVideo(video(10, [{ width: 1280, link: "https://player.vimeo.com/external/10.mp4" }]))).toBeNull()
  })

  it("envia a chave no cabeçalho, busca em pt-BR e não repete fotos", async () => {
    let next = 100
    const { fn, calls } = fakeFetch((url) => {
      if (url.pathname === "/videos/search") {
        return { body: { videos: [video(7, [{ width: 1920, link: "https://videos.pexels.com/video-files/7/7-hd_1920_1080_30fps.mp4" }])] } }
      }
      // Toda busca por descrição devolve a mesma foto 1 primeiro: a segunda descrição deve pegar outra.
      return { body: { photos: [photo(1), photo(next++), photo(next++)] } }
    })
    const client = new PexelsClient({ apiKey: "chave-teste", fetch: fn })
    const lib = await resolveMedia(client, { descriptions: ["Pães na bancada", "Bolo de fubá", "Pães na bancada"], keywords: ["bakery", "bread"], videoQuery: "baker" })
    expect(calls.every((c) => c.auth === "chave-teste")).toBe(true)
    expect(calls[0]?.url.searchParams.get("query")).toBe("bakery bread")
    expect(calls[1]?.url.searchParams.get("locale")).toBe("pt-BR")
    expect(Object.keys(lib.images)).toEqual(["Pães na bancada", "Bolo de fubá"])
    const urls = [...Object.values(lib.images).map(stockUrl), stockUrl(lib.ctaImage)]
    expect(new Set(urls).size).toBe(urls.length)
    expect(lib.heroVideo?.width).toBe(1920)
  })

  it("chave inválida interrompe as buscas e devolve biblioteca vazia", async () => {
    const { fn, calls } = fakeFetch(() => ({ status: 401, body: { error: "unauthorized" } }))
    const warnings: unknown[] = []
    const lib = await resolveMedia(new PexelsClient({ apiKey: "x", fetch: fn }), { descriptions: ["a", "b", "c"], keywords: [], segment: "food" }, {
      onWarning: (_m, e) => warnings.push(e),
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.url.searchParams.get("query")).toBe("artisan food restaurant")
    expect(lib.images).toEqual({})
    expect(warnings[0]).toBeInstanceOf(MediaError)
  })

  it("sem resultado pela descrição, usa o conjunto geral", async () => {
    const { fn } = fakeFetch((url) => ({ body: { photos: url.searchParams.get("locale") ? [] : [photo(5), photo(6)] } }))
    const lib = await resolveMedia(new PexelsClient({ apiKey: "x", fetch: fn }), { descriptions: ["Fachada"], keywords: ["bakery", "bread"] })
    expect(stockUrl(lib.images.Fachada)).toContain("/photos/5/")
    expect(stockUrl(lib.ctaImage)).toContain("/photos/6/")
  })

  it("exige chave", () => {
    expect(() => new PexelsClient({ apiKey: "" })).toThrow(MediaError)
  })
})
