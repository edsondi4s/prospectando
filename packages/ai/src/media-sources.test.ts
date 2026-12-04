import { describe, expect, it } from "vitest"
import { MediaError, PexelsClient, PixabayClient, UnsplashClient, createStockSources, resolveMedia, type StockStore } from "./media"

const ORG = "0b9c2c51-4a0e-4b7a-9d55-2f1b6c1e7a10"

type Reply = { status?: number; body?: unknown; bytes?: number; type?: string }
function fakeFetch(handler: (url: URL) => Reply) {
  const calls: { url: URL; auth: string | null }[] = []
  const fn = ((input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url)
    calls.push({ url, auth: new Headers(init?.headers).get("authorization") })
    const r = handler(url)
    if (r.bytes !== undefined) {
      return Promise.resolve(new Response(new Uint8Array(r.bytes), { status: r.status ?? 200, headers: { "content-type": r.type ?? "image/jpeg" } }))
    }
    return Promise.resolve(new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200, headers: { "content-type": "application/json" } }))
  }) as typeof fetch
  return { fn, calls }
}

const unsplashPhoto = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  width: 5000,
  height: 3333,
  color: "#c0a080",
  urls: { raw: `https://images.unsplash.com/photo-1509440159596-${id}?ixid=M3wxMjA3fDB8MXxzZWFyY2g&ixlib=rb-4.0.3`, small: "x" },
  links: { html: `https://unsplash.com/photos/${id}`, download_location: `https://api.unsplash.com/photos/${id}/download?ixid=M3wxMjA3` },
  user: { name: "Ana Lima", username: "analima", links: { html: "https://unsplash.com/@analima" } },
  ...extra,
})

const pixabayImage = (id: number) => ({
  id,
  pageURL: `https://pixabay.com/photos/pao-${String(id)}/`,
  imageWidth: 6000,
  imageHeight: 4000,
  webformatURL: `https://pixabay.com/get/g${String(id)}_640.jpg`,
  largeImageURL: `https://pixabay.com/get/g${String(id)}_1280.jpg`,
  user: "Bia Souza",
  user_id: 123,
})

const pixabayVideo = (id: number) => ({
  id,
  pageURL: `https://pixabay.com/videos/padaria-${String(id)}/`,
  duration: 20,
  videos: {
    large: { url: `https://cdn.pixabay.com/video/2024/01/01/${String(id)}-large.mp4`, width: 3840, height: 2160, size: 90_000_000, thumbnail: "https://cdn.pixabay.com/video/l.jpg" },
    medium: { url: `https://cdn.pixabay.com/video/2024/01/01/${String(id)}-medium.mp4`, width: 1920, height: 1080, size: 12_000_000, thumbnail: `https://cdn.pixabay.com/video/2024/01/01/${String(id)}-medium.jpg` },
    tiny: { url: `https://cdn.pixabay.com/video/2024/01/01/${String(id)}-tiny.mp4`, width: 640, height: 360, size: 900_000, thumbnail: "x" },
  },
  user: "Bia Souza",
  user_id: 123,
})

describe("Unsplash", () => {
  it("usa Client-ID, guarda só o ixid, crédito com UTM e ignora fotos pagas", async () => {
    const { fn, calls } = fakeFetch(() => ({ body: { results: [unsplashPhoto("a1"), unsplashPhoto("b2", { premium: true }), unsplashPhoto("c3", { urls: { raw: "https://plus.unsplash.com/premium_photo-1?ixid=x" } })] } }))
    const client = new UnsplashClient({ accessKey: "chave-unsplash", appName: "leadstudio", fetch: fn })
    const hits = await client.searchPhotos("padaria", { perPage: 10, locale: "pt-BR" })
    expect(calls[0]?.auth).toBe("Client-ID chave-unsplash")
    expect(calls[0]?.url.searchParams.get("lang")).toBe("pt")
    expect(hits.map((h) => h.id)).toEqual(["a1"])
    expect(hits[0]?.ready).toMatchObject({
      provider: "unsplash",
      url: "https://images.unsplash.com/photo-1509440159596-a1?ixid=M3wxMjA3fDB8MXxzZWFyY2g",
      credit: { name: "Ana Lima", url: "https://unsplash.com/@analima?utm_source=leadstudio&utm_medium=referral" },
    })
  })

  it("ao usar a foto, avisa o download no endpoint oficial", async () => {
    const { fn, calls } = fakeFetch((url) => (url.pathname.endsWith("/download") ? { body: { url: "x" } } : { body: { results: [unsplashPhoto("a1")] } }))
    const client = new UnsplashClient({ accessKey: "k", fetch: fn })
    const [hit] = await client.searchPhotos("padaria")
    await client.pickPhoto("a1", { orgId: ORG }, hit)
    expect(calls.at(-1)?.url.href).toBe("https://api.unsplash.com/photos/a1/download?ixid=M3wxMjA3")
    expect(calls.at(-1)?.auth).toBe("Client-ID k")
  })

  it("escolha sem candidato do servidor refaz a busca pelo id", async () => {
    const { fn, calls } = fakeFetch((url) => (url.pathname === "/photos/a1" ? { body: unsplashPhoto("a1") } : { body: {} }))
    const image = await new UnsplashClient({ accessKey: "k", fetch: fn }).pickPhoto("a1", { orgId: ORG })
    expect(image.provider).toBe("unsplash")
    expect(calls.map((c) => c.url.pathname)).toEqual(["/photos/a1", "/photos/a1/download"])
    await expect(new UnsplashClient({ accessKey: "k", fetch: fn }).pickPhoto("../x", { orgId: ORG })).rejects.toBeInstanceOf(MediaError)
  })
})

describe("Pixabay", () => {
  function store() {
    const saved: { path: string; bytes: number; type: string }[] = []
    const fn: StockStore = (path, body, type) => {
      saved.push({ path, bytes: body.byteLength, type })
      return Promise.resolve()
    }
    return { fn, saved }
  }

  it("busca com a chave na URL, em cache por 24 h, e a prévia é o link temporário", async () => {
    let now = 0
    const { fn, calls } = fakeFetch(() => ({ body: { hits: [pixabayImage(7), { ...pixabayImage(8), largeImageURL: "https://evil.example/x.jpg" }] } }))
    const client = new PixabayClient({ apiKey: "chave-pixabay", fetch: fn, now: () => now })
    const hits = await client.searchPhotos("padaria", { locale: "pt-BR" })
    expect(calls[0]?.url.searchParams.get("key")).toBe("chave-pixabay")
    expect(calls[0]?.url.searchParams.get("safesearch")).toBe("true")
    expect(hits).toEqual([{ provider: "pixabay", id: "7", preview: "https://pixabay.com/get/g7_640.jpg", width: 1280, height: 853, creditName: "Bia Souza" }])
    await client.searchPhotos("padaria", { locale: "pt-BR" })
    expect(calls).toHaveLength(1)
    now = 25 * 60 * 60 * 1000
    await client.searchPhotos("padaria", { locale: "pt-BR" })
    expect(calls).toHaveLength(2)
  })

  it("escolher a foto baixa o arquivo grande e grava a cópia da organização", async () => {
    const { fn } = fakeFetch((url) => (url.hostname === "pixabay.com" && url.pathname.startsWith("/get/") ? { bytes: 2048 } : { body: { hits: [pixabayImage(7)] } }))
    const s = store()
    const image = await new PixabayClient({ apiKey: "k", fetch: fn, store: s.fn }).pickPhoto("7", { orgId: ORG })
    expect(s.saved).toEqual([{ path: `org/${ORG}/pixabay/photo-7.jpg`, bytes: 2048, type: "image/jpeg" }])
    expect(image).toMatchObject({
      provider: "pixabay",
      url: `/storage/v1/object/public/stock-media/org/${ORG}/pixabay/photo-7.jpg`,
      width: 1280,
      credit: { name: "Bia Souza", url: "https://pixabay.com/users/biasouza-123/" },
    })
  })

  it("arquivo de tipo inesperado não é gravado", async () => {
    const { fn } = fakeFetch((url) => (url.pathname.startsWith("/get/") ? { bytes: 10, type: "text/html" } : { body: { hits: [pixabayImage(7)] } }))
    const s = store()
    await expect(new PixabayClient({ apiKey: "k", fetch: fn, store: s.fn }).pickPhoto("7", { orgId: ORG })).rejects.toBeInstanceOf(MediaError)
    expect(s.saved).toEqual([])
  })

  it("vídeo: versão HD de até 40 MB, com pôster, ambos copiados", async () => {
    const { fn } = fakeFetch((url) => {
      if (url.hostname === "cdn.pixabay.com") return url.pathname.endsWith(".mp4") ? { bytes: 4096, type: "video/mp4" } : { bytes: 1024 }
      return { body: { hits: [pixabayVideo(9)] } }
    })
    const s = store()
    const client = new PixabayClient({ apiKey: "k", fetch: fn, store: s.fn })
    const [hit] = await client.searchVideos("padaria")
    expect(hit).toMatchObject({ id: "9", width: 1920, previewVideo: "https://cdn.pixabay.com/video/2024/01/01/9-tiny.mp4" })
    const video = await client.pickVideo("9", { orgId: ORG })
    expect(s.saved.map((f) => f.path)).toEqual([`org/${ORG}/pixabay/poster-9.jpg`, `org/${ORG}/pixabay/video-9.mp4`])
    expect(video).toMatchObject({ provider: "pixabay", width: 1920, url: `/storage/v1/object/public/stock-media/org/${ORG}/pixabay/video-9.mp4` })
  })

  it("chave inválida (400 do Pixabay) vira erro de autenticação", async () => {
    const { fn } = fakeFetch(() => ({ status: 400, body: "[ERROR 400] Invalid or missing API key" }))
    await expect(new PixabayClient({ apiKey: "k", fetch: fn }).searchPhotos("x")).rejects.toMatchObject({ code: "auth" })
  })
})

describe("vários bancos", () => {
  it("Pexels com chave inválida: o Unsplash assume", async () => {
    const { fn, calls } = fakeFetch((url) => {
      if (url.hostname === "api.pexels.com") return { status: 401 }
      if (url.pathname.endsWith("/download")) return { body: {} }
      return { body: { results: [unsplashPhoto("a1"), unsplashPhoto("b2"), unsplashPhoto("c3")] } }
    })
    const sources = createStockSources({ PEXELS_API_KEY: "p".repeat(30), UNSPLASH_ACCESS_KEY: "u".repeat(30) }, { fetch: fn })
    const lib = await resolveMedia(sources, { descriptions: ["Pães", "Bolo"], keywords: ["bakery"] }, { orgId: ORG })
    expect(calls.filter((c) => c.url.hostname === "api.pexels.com")).toHaveLength(1)
    expect(Object.values(lib.images).map((p) => (p.kind === "stock" ? p.provider : null))).toEqual(["unsplash", "unsplash"])
    expect(lib.ctaImage).toBeDefined()
  })

  it("Pixabay só entra com onde gravar a cópia; Unsplash não tem vídeo", () => {
    expect(createStockSources({ PIXABAY_API_KEY: "x".repeat(30) }).map((s) => s.provider)).toEqual([])
    const sources = createStockSources({ UNSPLASH_ACCESS_KEY: "u".repeat(30), PIXABAY_API_KEY: "x".repeat(30) }, { store: () => Promise.resolve() })
    expect(sources.map((s) => [s.provider, s.hasVideos])).toEqual([["unsplash", false], ["pixabay", true]])
    expect(sources[0]).toBeInstanceOf(UnsplashClient)
    expect(new PexelsClient({ apiKey: "x" }).hasVideos).toBe(true)
  })
})
