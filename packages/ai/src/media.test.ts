import { describe, expect, it } from "vitest"
import type { Photo, StockImage } from "@leadstudio/site-schema"
import { MediaError, resolveMedia, type PhotoHit, type StockSource } from "./media"

/** URL da foto do banco licenciado (fotos enviadas não têm URL própria). */
const stockUrl = (p: Photo | undefined) => (p?.kind === "stock" ? p.url : undefined)

const image = (id: string): StockImage => ({
  kind: "stock",
  provider: "unsplash",
  url: `https://images.unsplash.com/photo-1509440159596-${id}?ixid=M3wxMjA3`,
  width: 4000,
  height: 2667,
  credit: { name: "Ana Lima", url: "https://unsplash.com/@analima" },
})

const hit = (id: string): PhotoHit => ({ provider: "unsplash", id, preview: "x", width: 4000, height: 2667, creditName: "Ana Lima", ready: image(id) })

/** Banco falso: o `handler` decide os ids devolvidos por busca (ou lança). */
function fakeSource(handler: (query: string, locale?: string) => string[]) {
  const queries: { query: string; locale?: string | undefined }[] = []
  const source: StockSource = {
    provider: "unsplash",
    label: "Falso",
    hasVideos: false,
    searchBudget: 10,
    searchPhotos: (query, options) => {
      queries.push({ query, locale: options?.locale })
      try {
        return Promise.resolve(handler(query, options?.locale).map(hit))
      } catch (err) {
        return Promise.reject(err instanceof Error ? err : new Error(String(err)))
      }
    },
    searchVideos: () => Promise.resolve([]),
    pickPhoto: (id, _ctx, h) => Promise.resolve(h?.ready ?? image(id)),
    pickVideo: () => Promise.reject(new MediaError("not_found", "sem vídeo")),
    check: () => Promise.resolve(),
  }
  return { source, queries }
}

describe("resolveMedia", () => {
  it("busca em pt-BR por descrição e não repete fotos", async () => {
    let next = 100
    // Toda busca devolve a mesma foto "a1" primeiro: a segunda descrição deve pegar outra.
    const { source, queries } = fakeSource(() => ["a1", `n${String(next++)}`, `n${String(next++)}`])
    const lib = await resolveMedia(source, { descriptions: ["Pães na bancada", "Bolo de fubá", "Pães na bancada"], keywords: ["bakery", "bread"] })
    expect(queries[0]).toEqual({ query: "bakery bread", locale: undefined })
    expect(queries[1]?.locale).toBe("pt-BR")
    expect(Object.keys(lib.images)).toEqual(["Pães na bancada", "Bolo de fubá"])
    const urls = [...Object.values(lib.images).map(stockUrl), stockUrl(lib.ctaImage)]
    expect(new Set(urls).size).toBe(urls.length)
    expect(lib.heroVideo).toBeUndefined()
  })

  it("chave inválida interrompe as buscas e devolve biblioteca vazia", async () => {
    const { source, queries } = fakeSource(() => {
      throw new MediaError("auth", "chave inválida")
    })
    const warnings: unknown[] = []
    const lib = await resolveMedia(source, { descriptions: ["a", "b", "c"], keywords: [], segment: "food" }, { onWarning: (_m, e) => warnings.push(e) })
    expect(queries).toHaveLength(1)
    expect(queries[0]?.query).toBe("artisan food restaurant")
    expect(lib.images).toEqual({})
    expect(warnings[0]).toBeInstanceOf(MediaError)
  })

  it("sem resultado pela descrição, usa o conjunto geral", async () => {
    const { source } = fakeSource((_q, locale) => (locale ? [] : ["p5", "p6"]))
    const lib = await resolveMedia(source, { descriptions: ["Fachada"], keywords: ["bakery", "bread"] })
    expect(stockUrl(lib.images.Fachada)).toContain("-p5?")
    expect(stockUrl(lib.ctaImage)).toContain("-p6?")
  })
})
