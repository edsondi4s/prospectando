import { describe, expect, it } from "vitest"
import { MediaError, PexelsClient, UnsplashClient, createStockSources, resolveMedia } from "./media"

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

  it("Unsplash não tem vídeo; Pexels tem", () => {
    const sources = createStockSources({ UNSPLASH_ACCESS_KEY: "u".repeat(30) })
    expect(sources.map((s) => [s.provider, s.hasVideos])).toEqual([["unsplash", false]])
    expect(sources[0]).toBeInstanceOf(UnsplashClient)
    expect(new PexelsClient({ apiKey: "x" }).hasVideos).toBe(true)
  })
})
