import { describe, expect, it, vi } from "vitest"
import { isSocialProfileUrl, normalizeWebsiteUrl, phoneToE164, toE164 } from "./contact"
import {
  accentInsensitivePattern,
  buildOverpassQuery,
  createOsmClient,
  matchNiches,
  MAX_RESULTS,
  classifyErrorPage,
  OsmError,
  OVERPASS_HEDGE_DELAY_MS,
  parseElement,
  parseNominatimResponse,
  parseOutline,
  parseOverpassResponse,
  OVERPASS_RETRY_DELAY_MS,
  PUBLIC_OVERPASS_URLS,
} from "./osm"
import { computeOpportunityScore, SCORE_VERSION, scoreBand } from "./scoring"

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error("valor ausente")
  return value
}

describe("contact", () => {
  it("converte telefone internacional para E.164", () => {
    expect(toE164("+55 11 99999-0001")).toBe("+5511999990001")
    expect(toE164("(11) 99999-0001")).toBeNull()
    expect(toE164("+0 123")).toBeNull()
    expect(toE164(null)).toBeNull()
  })

  it("normaliza telefones brasileiros em formato livre", () => {
    expect(phoneToE164("(11) 3333-4444")).toBe("+551133334444")
    expect(phoneToE164("011 98888-7777")).toBe("+5511988887777")
    expect(phoneToE164("+55 21 2222-3333; +55 21 99999-0000")).toBe("+552122223333")
    expect(phoneToE164("5511999990001")).toBe("+5511999990001")
    expect(phoneToE164("123")).toBeNull()
    expect(phoneToE164(null)).toBeNull()
  })

  it("aceita somente URLs http(s) sem credenciais", () => {
    expect(normalizeWebsiteUrl("https://exemplo.com.br")).toBe("https://exemplo.com.br/")
    expect(normalizeWebsiteUrl("javascript:alert(1)")).toBeNull()
    expect(normalizeWebsiteUrl("https://user:pass@exemplo.com")).toBeNull()
    expect(normalizeWebsiteUrl("não é url")).toBeNull()
  })

  it("detecta perfis sociais", () => {
    expect(isSocialProfileUrl("https://www.instagram.com/padaria")).toBe(true)
    expect(isSocialProfileUrl("https://m.facebook.com/x")).toBe(true)
    expect(isSocialProfileUrl("https://linktr.ee/x")).toBe(true)
    expect(isSocialProfileUrl("https://notinstagram.com")).toBe(false)
    expect(isSocialProfileUrl("https://padaria.com.br")).toBe(false)
  })
})

describe("scoring v2", () => {
  it("pontua 100 para negócio sem site, com telefone, e-mail e endereço", () => {
    const result = computeOpportunityScore({ websiteUrl: null, hasPhone: true, hasEmail: true, hasAddress: true })
    expect(result.score).toBe(100)
    expect(result.version).toBe(SCORE_VERSION)
    expect(SCORE_VERSION).toBe(2)
    expect(result.breakdown.map((f) => f.key)).toEqual(["no_website", "has_phone", "has_email", "has_address"])
  })

  it("rede social conta como oportunidade menor que ausência de site", () => {
    const base = { hasPhone: false, hasEmail: false, hasAddress: false }
    const social = computeOpportunityScore({ ...base, websiteUrl: "https://instagram.com/x" })
    const none = computeOpportunityScore({ ...base, websiteUrl: null })
    expect(social.score).toBeLessThan(none.score)
    expect(social.score).toBeGreaterThan(0)
  })

  it("empresa com site próprio e sem contatos pontua zero; fechada pontua zero", () => {
    expect(computeOpportunityScore({ websiteUrl: "https://a.com", hasPhone: false, hasEmail: false, hasAddress: false }).score).toBe(0)
    const closed = computeOpportunityScore({ websiteUrl: null, hasPhone: true, hasEmail: true, hasAddress: true, closed: true })
    expect(closed.score).toBe(0)
    expect(closed.breakdown[0]?.key).toBe("closed")
  })

  it("classifica faixas", () => {
    expect(scoreBand(80)).toBe("high")
    expect(scoreBand(50)).toBe("medium")
    expect(scoreBand(10)).toBe("low")
  })
})

describe("osm: catálogo e consulta", () => {
  it("reconhece nichos sem acento e por palavra inteira", () => {
    expect(matchNiches("Padaria").map((n) => n.label)).toEqual(["Padaria"])
    // nome exato do nicho (escolhido nas sugestões) não arrasta nichos parecidos
    expect(matchNiches("Clínica odontológica").map((n) => n.label)).toEqual(["Clínica odontológica"])
    expect(matchNiches("clinica odontologica no centro").map((n) => n.label)).toContain("Clínica odontológica")
    expect(matchNiches("barbearia").map((n) => n.label)).toEqual(["Barbearia"])
    // "bar" não pode casar dentro de "barbearia"
    expect(matchNiches("barbearia").some((n) => n.label === "Bar")).toBe(false)
    expect(matchNiches("xyz qualquer")).toEqual([])
  })

  it("gera regex segura e sem acentos para o nome", () => {
    expect(accentInsensitivePattern("Açaí")).toBe("[aáàâãä][cç][aáàâãä][iíìîï]")
    const evil = must(accentInsensitivePattern('pão"];out;(node(1);'))
    expect(evil).not.toMatch(/["();]/)
    expect(accentInsensitivePattern("ab")).toBeNull()
  })

  it("nicho conhecido usa filtros exatos (indexados) e não faz regex global no nome", () => {
    const q = buildOverpassQuery("pizzaria", { kind: "around", latitude: -23.5, longitude: -46.6, radiusMeters: 999_999 })
    expect(q).toContain("[out:json][timeout:20]")
    // Raio limitado a 50 km e convertido em caixa (filtro espacial indexado).
    expect(q).not.toContain("around")
    expect(q).toContain('nwr["amenity"="restaurant"]["cuisine"~"pizza"]["name"](-23.949156,-47.089778,-23.050844,-46.110222);')
    expect(q).not.toContain('["name"~')
    expect(q).toContain("out center tags qt 400;")
    const box = buildOverpassQuery("padaria", { kind: "bbox", south: -23.6, west: -46.7, north: -23.5, east: -46.6 })
    expect(box).toContain('nwr["shop"="bakery"]["name"](-23.600000,-46.700000,-23.500000,-46.600000);')
  })

  it("termo livre busca pelo nome só entre estabelecimentos da área", () => {
    const q = buildOverpassQuery("Zé do Pastel", { kind: "around", latitude: 0, longitude: 0, radiusMeters: 1000 })
    expect(q).toContain('nwr["shop"]["name"](-0.008983,-0.008983,0.008983,0.008983);')
    expect(q).toContain(")->.biz;nwr.biz[")
    expect(q).toMatch(/nwr\.biz\["name"~"[^"]+",i\];out center tags qt 400;$/)
  })

  it("termos maliciosos não escapam da string da consulta", () => {
    const q = buildOverpassQuery('loja"]; node(1); out; ("', { kind: "around", latitude: 0, longitude: 0, radiusMeters: 1000 })
    const nameClause = q.match(/nwr\.biz\["name"~"([^"]*)",i]/)
    expect(nameClause?.[1]).toMatch(/^[a-z0-9[\] áàâãäéèêëíìîïóòôõöúùûüç-]+$/)
    expect(q.split('"').length % 2).toBe(1)
  })

  it("rejeita termo curto sem nicho", () => {
    expect(() => buildOverpassQuery("ab", { kind: "around", latitude: 0, longitude: 0, radiusMeters: 1000 })).toThrow(OsmError)
  })
})

const node = {
  type: "node",
  id: 123,
  lat: -23.55,
  lon: -46.63,
  tags: {
    name: "Padaria Bom Pão",
    shop: "bakery",
    "addr:street": "Rua A",
    "addr:housenumber": "10",
    "addr:suburb": "Centro",
    "addr:city": "São Paulo",
    "addr:state": "SP",
    phone: "(11) 3333-4444",
    email: "contato@bompao.com.br",
    "contact:instagram": "bompao",
    opening_hours: "Mo-Sa 06:00-20:00",
  },
}

describe("osm: parse", () => {
  it("normaliza um estabelecimento", () => {
    const p = must(parseElement(node))
    expect(p.placeId).toBe("node/123")
    expect(p.osmUrl).toBe("https://www.openstreetmap.org/node/123")
    expect(p.address).toBe("Rua A, 10 - Centro")
    expect(p.city).toBe("São Paulo")
    expect(p.phoneE164).toBe("+551133334444")
    expect(p.email).toBe("contato@bompao.com.br")
    expect(p.websiteUrl).toBe("https://instagram.com/bompao")
    expect(p.category).toBe("Padaria")
    expect(p.primaryType).toBe("shop=bakery")
    // rede social (35) + telefone (25) + e-mail (15) + endereço (10)
    expect(p.score.score).toBe(85)
  })

  it("usa o centro de ways e o contexto da região", () => {
    const way = { type: "way", id: 9, center: { lat: 1, lon: 2 }, tags: { name: "Oficina X", shop: "car_repair", website: "https://x.com.br" } }
    const p = must(parseElement(way, { city: "Campinas", state: "SP" }))
    expect([p.latitude, p.longitude]).toEqual([1, 2])
    expect(p.city).toBe("Campinas")
    expect(p.websiteUrl).toBe("https://x.com.br/")
    expect(p.score.score).toBe(0)
  })

  it("descarta itens sem nome, ids inválidos, desativados e URLs perigosas", () => {
    expect(parseElement({ type: "node", id: 1, tags: { shop: "bakery" } })).toBeNull()
    expect(parseElement({ type: "area", id: 1, tags: { name: "x" } })).toBeNull()
    expect(parseElement({ type: "node", id: -1, tags: { name: "x" } })).toBeNull()
    expect(parseElement({ type: "node", id: 2, tags: { name: "x", shop: "vacant" } })).toBeNull()
    const js = must(parseElement({ type: "node", id: 3, tags: { name: "y", website: "javascript:alert(1)" } }))
    expect(js.websiteUrl).toBeNull()
    expect(must(parseElement({ type: "node", id: 4, tags: { name: "z", email: "não é email" } })).email).toBeNull()
  })

  it("ordena por score, remove duplicados e limita a quantidade", () => {
    const elements = [
      { type: "node", id: 1, lat: 0, lon: 0, tags: { name: "Com site", website: "https://a.com" } },
      node,
      node,
      ...Array.from({ length: 150 }, (_, i) => ({ type: "node", id: 1000 + i, lat: 0, lon: 0, tags: { name: `L${i}`, shop: "bakery" } })),
      { foo: "bar" },
    ]
    const r = parseOverpassResponse({ elements }, { center: { latitude: 0, longitude: 0 } })
    expect(r.places[0]?.placeId).toBe("node/123")
    expect(r.places).toHaveLength(MAX_RESULTS)
    expect(r.total).toBe(152)
    expect(r.discarded).toBe(1)
    expect(() => parseOverpassResponse({ nope: 1 })).toThrow(OsmError)
  })

  it("lê o Nominatim", () => {
    const g = must(
      parseNominatimResponse([
      { lat: "-23.56", lon: "-46.69", display_name: "Pinheiros, São Paulo", boundingbox: ["-23.58", "-23.54", "-46.70", "-46.67"], address: { city: "São Paulo", "ISO3166-2-lvl4": "BR-SP" } },
      ]),
    )
    expect(g.bbox).toEqual({ south: -23.58, north: -23.54, west: -46.7, east: -46.67 })
    expect(g.state).toBe("SP")
    expect(g.city).toBe("São Paulo")
    expect(parseNominatimResponse([])).toBeNull()
  })
})

describe("osm: cliente", () => {
  const overpassOk = { elements: [node] }
  const nominatimOk = [{ lat: "-23.56", lon: "-46.69", display_name: "Pinheiros", boundingbox: ["-23.58", "-23.54", "-46.70", "-46.67"], address: {} }]

  function fakeFetch(handler: (url: string, init: RequestInit) => Response) {
    return vi.fn(async (url: string, init: RequestInit) => handler(url, init))
  }

  it("geocodifica a região, consulta o Overpass com User-Agent e usa cache", async () => {
    const fetch = fakeFetch((url) => new Response(JSON.stringify(url.includes("nominatim") ? nominatimOk : overpassOk), { status: 200 }))
    const client = createOsmClient({ userAgent: "LeadStudio-test", fetch, sleep: async () => {} })
    const r = await client.search({ keyword: "padaria", region: "Pinheiros" })
    expect(r.places[0]?.name).toBe("Padaria Bom Pão")
    expect(r.regionLabel).toBe("Pinheiros")
    const [nomUrl, nomInit] = must(fetch.mock.calls[0])
    expect(nomUrl).toContain("https://nominatim.openstreetmap.org/search?")
    expect(nomUrl).toContain("countrycodes=br")
    expect((nomInit.headers as Record<string, string>)["User-Agent"]).toBe("LeadStudio-test")
    const [ovUrl, ovInit] = must(fetch.mock.calls[1])
    expect(ovUrl).toBe("https://overpass-api.de/api/interpreter")
    expect(ovInit.method).toBe("POST")
    expect(ovInit.redirect).toBe("error")
    expect(decodeURIComponent(String(ovInit.body))).toContain("(-23.580000,-46.700000,-23.540000,-46.670000)")

    await client.search({ keyword: "padaria", region: "pinheiros" })
    expect(fetch.mock.calls.filter(([u]) => u.includes("nominatim"))).toHaveLength(1)
  })

  it("busca no município pelo código IBGE sem passar pelo Nominatim", async () => {
    const fetch = fakeFetch(() => new Response(JSON.stringify({ elements: [{ type: "area", id: 3600298285 }, node] }), { status: 200 }))
    const client = createOsmClient({ userAgent: "x", fetch })
    const r = await client.search({ keyword: "padaria", admin: { kind: "city", ibge: 3509502, name: "Campinas", uf: "SP" } })
    expect(r.regionLabel).toBe("Campinas - SP")
    expect(r.places).toHaveLength(1)
    expect(r.discarded).toBe(0)
    expect(fetch).toHaveBeenCalledTimes(1)
    const query = decodeURIComponent(String(must(fetch.mock.calls[0])[1].body)).replace(/\+/g, " ")
    expect(query).toContain('area["boundary"="administrative"]["IBGE:GEOCODIGO"="3509502"]->.r;.r out ids;')
    expect(query).toContain('nwr["shop"="bakery"]["name"](area.r);')
  })

  it("município sem limite no OSM cai para a geocodificação pelo nome", async () => {
    const fetch = fakeFetch((url, init) => {
      if (url.includes("nominatim")) return new Response(JSON.stringify(nominatimOk))
      const q = decodeURIComponent(String(init.body))
      return new Response(JSON.stringify({ elements: q.includes("IBGE") ? [] : [node] }))
    })
    const client = createOsmClient({ userAgent: "x", fetch, sleep: async () => {} })
    const r = await client.search({ keyword: "padaria", admin: { kind: "city", ibge: 1234567, name: "Lugarejo", uf: "MG" } })
    expect(r.places).toHaveLength(1)
    expect(must(fetch.mock.calls[1])[0]).toContain("q=Lugarejo%2C+MG")
  })

  it("localiza a cidade escolhida com contorno simplificado (consulta estruturada, com cache)", async () => {
    const answer = [
      {
        lat: "-3.73",
        lon: "-38.52",
        display_name: "Fortaleza",
        boundingbox: ["-3.89", "-3.69", "-38.64", "-38.40"],
        address: {},
        geojson: { type: "Polygon", coordinates: [[[-38.6, -3.8], [-38.4, -3.8], [-38.5, -3.7], [-38.6, -3.8]]] },
      },
    ]
    const fetch = fakeFetch(() => new Response(JSON.stringify(answer)))
    const client = createOsmClient({ userAgent: "x", fetch, sleep: async () => {} })
    const place = { kind: "city" as const, ibge: 2304400, name: "Fortaleza", uf: "CE" }
    const b = must(await client.resolveAdmin(place))
    expect(b.bbox).toEqual({ south: -3.89, west: -38.64, north: -3.69, east: -38.4 })
    expect(b.outline).toEqual([[[-3.8, -38.6], [-3.8, -38.4], [-3.7, -38.5], [-3.8, -38.6]]])
    const url = must(fetch.mock.calls[0])[0]
    expect(url).toContain("city=Fortaleza")
    expect(url).toContain("polygon_geojson=1")
    await client.resolveAdmin(place)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("descarta contornos inválidos ou grandes demais", () => {
    expect(parseOutline({ type: "Point", coordinates: [0, 0] })).toBeNull()
    const big = { type: "Polygon", coordinates: [Array.from({ length: 5000 }, (_, i) => [i / 1e4, 0])] }
    expect(parseOutline(big)).toBeNull()
  })

  it("estado inteiro exige nicho do catálogo e valida a UF", async () => {
    const fetch = fakeFetch(() => new Response(JSON.stringify({ elements: [{ type: "area", id: 1 }] })))
    const client = createOsmClient({ userAgent: "x", fetch })
    const r = await client.search({ keyword: "dentista", admin: { kind: "state", uf: "SP", name: "São Paulo" } })
    expect(r.regionLabel).toBe("São Paulo (estado)")
    expect(decodeURIComponent(String(must(fetch.mock.calls[0])[1].body))).toContain('"ISO3166-2"="BR-SP"')
    await expect(client.search({ keyword: "Zé do Pastel", admin: { kind: "state", uf: "SP", name: "São Paulo" } })).rejects.toMatchObject({ code: "niche_required" })
    await expect(client.search({ keyword: "padaria", admin: { kind: "state", uf: 'S"]', name: "x" } })).rejects.toMatchObject({ code: "invalid_request" })
    const empty = createOsmClient({ userAgent: "x", fetch: fakeFetch(() => new Response(JSON.stringify({ elements: [] }))) })
    await expect(empty.search({ keyword: "padaria", admin: { kind: "state", uf: "SP", name: "São Paulo" } })).rejects.toMatchObject({ code: "region_not_found" })
  })

  it("respeita 1 requisição/s no Nominatim", async () => {
    let t = 0
    const waits: number[] = []
    const fetch = fakeFetch(() => new Response(JSON.stringify(nominatimOk), { status: 200 }))
    const client = createOsmClient({
      userAgent: "x",
      fetch,
      now: () => t,
      sleep: async (ms) => {
        waits.push(ms)
        t += ms
      },
    })
    await Promise.all([client.geocode("A cidade"), client.geocode("B cidade")])
    expect(waits).toEqual([1100])
  })

  it("centro tem prioridade sobre a região e não chama o Nominatim", async () => {
    const fetch = fakeFetch(() => new Response(JSON.stringify(overpassOk), { status: 200 }))
    const client = createOsmClient({ userAgent: "x", fetch })
    const r = await client.search({ keyword: "padaria", region: "ignorada", center: { latitude: -23.55, longitude: -46.63 }, radiusMeters: 2000 })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(decodeURIComponent(String(must(fetch.mock.calls[0])[1].body))).toContain("(-23.567966,-46.649599,-23.532034,-46.610401)")
    expect(r.area).toEqual({ kind: "circle", latitude: -23.55, longitude: -46.63, radiusMeters: 2000 })
  })

  it("descarta resultados fora do raio (a caixa é maior que o círculo)", async () => {
    const corner = { ...node, id: 999, lat: -23.5665, lon: -46.648 }
    const fetch = fakeFetch(() => new Response(JSON.stringify({ elements: [node, corner] }), { status: 200 }))
    const client = createOsmClient({ userAgent: "x", fetch })
    const r = await client.search({ keyword: "padaria", center: { latitude: -23.55, longitude: -46.63 }, radiusMeters: 2000 })
    expect(r.places.map((p) => p.placeId)).toEqual(["node/123"])
  })

  it("respeita a quantidade de leads pedida e pede ao Overpass só uma folga proporcional", async () => {
    const many = { elements: Array.from({ length: 30 }, (_, i) => ({ ...node, id: 1000 + i, lat: -23.55 + i * 1e-5 })) }
    const fetch = fakeFetch(() => new Response(JSON.stringify(many), { status: 200 }))
    const client = createOsmClient({ userAgent: "x", fetch })
    const r = await client.search({ keyword: "padaria", center: { latitude: -23.55, longitude: -46.63 }, radiusMeters: 2000, limit: 10 })
    expect(r.places).toHaveLength(10)
    expect(r.total).toBe(30)
    expect(decodeURIComponent(String(must(fetch.mock.calls[0])[1].body)).replace(/\+/g, " ")).toContain("out center tags qt 40;")
  })

  it("instância lenta: a próxima começa em paralelo e a primeira resposta vence", async () => {
    vi.useFakeTimers()
    try {
      let slowAborted = false
      const fetch = vi.fn((url: string, init: RequestInit) => {
        if (url.includes("overpass-api.de")) {
          return new Promise<Response>((_, reject) => {
            init.signal?.addEventListener("abort", () => {
              slowAborted = true
              reject(Object.assign(new Error("aborted"), { name: "AbortError" }))
            })
          })
        }
        return Promise.resolve(new Response(JSON.stringify(overpassOk), { status: 200 }))
      })
      const client = createOsmClient({ userAgent: "x", fetch })
      const pending = client.search({ keyword: "padaria", center: { latitude: -23.55, longitude: -46.63 } })
      await vi.advanceTimersByTimeAsync(OVERPASS_HEDGE_DELAY_MS)
      const r = await pending
      expect(r.places).toHaveLength(1)
      expect(fetch.mock.calls.map(([u]) => u)).toEqual(["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"])
      expect(slowAborted).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it("registra as tentativas de cada instância quando todas falham", async () => {
    const fetch = fakeFetch(() => new Response("", { status: 504 }))
    const sleep = vi.fn(async () => {})
    const client = createOsmClient({ userAgent: "x", fetch, sleep })
    const error = await client.search({ keyword: "padaria", center: { latitude: -23.55, longitude: -46.63 } }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OsmError)
    expect((error as OsmError).code).toBe("busy")
    // Duas rodadas pelas instâncias públicas, com uma pausa entre elas.
    expect((error as OsmError).attempts).toHaveLength(PUBLIC_OVERPASS_URLS.length * 2)
    expect((error as OsmError).attempts.every((a) => a.code === "busy" && a.status === 504)).toBe(true)
    expect(sleep).toHaveBeenCalledWith(OVERPASS_RETRY_DELAY_MS)
  })

  it("segunda rodada recupera quando as instâncias voltam", async () => {
    let calls = 0
    const fetch = fakeFetch(() => (++calls <= PUBLIC_OVERPASS_URLS.length ? new Response("", { status: 502 }) : new Response(JSON.stringify(overpassOk), { status: 200 })))
    const client = createOsmClient({ userAgent: "x", fetch, sleep: async () => {} })
    const r = await client.search({ keyword: "padaria", center: { latitude: -23.55, longitude: -46.63 } })
    expect(r.places).toHaveLength(1)
  })

  it("tenta o Nominatim de novo em falha passageira", async () => {
    let n = 0
    const fetch = fakeFetch((url) => {
      if (url.includes("nominatim")) return ++n === 1 ? new Response("", { status: 503 }) : new Response("[]", { status: 200 })
      return new Response(JSON.stringify(overpassOk), { status: 200 })
    })
    const client = createOsmClient({ userAgent: "x", fetch, sleep: async () => {} })
    await expect(client.geocode("Lugar Nenhum")).resolves.toBeNull()
    expect(n).toBe(2)
  })

  it("instância que responde página de erro (200, não JSON) não interrompe a busca", async () => {
    const fetch = fakeFetch((url) => {
      if (url.includes("overpass-api.de")) return new Response("<html><body>Dispatcher_Client::request_read_and_idx::timeout</body></html>", { status: 200 })
      if (url.includes("private.coffee")) return new Response("<osm><remark>something odd</remark></osm>", { status: 200 })
      return new Response(JSON.stringify(overpassOk), { status: 200 })
    })
    const client = createOsmClient({ userAgent: "x", fetch })
    const r = await client.search({ keyword: "padaria", center: { latitude: -23.55, longitude: -46.63 } })
    expect(r.places).toHaveLength(1)
    expect(fetch).toHaveBeenCalledTimes(3)
  })

  it("classifica páginas de erro das instâncias", () => {
    expect(classifyErrorPage("<html>429 Too Many Requests</html>")).toBe("rate_limited")
    expect(classifyErrorPage("<html>The server is probably too busy to handle your request.</html>")).toBe("busy")
    expect(classifyErrorPage("<osm>???</osm>")).toBe("invalid_response")
  })

  it("reaproveita a mesma consulta por 10 min", async () => {
    let t = 0
    const fetch = fakeFetch(() => new Response(JSON.stringify(overpassOk), { status: 200 }))
    const client = createOsmClient({ userAgent: "x", fetch, now: () => t })
    const params = { keyword: "padaria", center: { latitude: -23.55, longitude: -46.63 }, radiusMeters: 2000 }
    await client.search(params)
    t = 9 * 60_000
    await client.search(params)
    expect(fetch).toHaveBeenCalledTimes(1)
    t = 11 * 60_000
    await client.search(params)
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it("recusa regiões amplas e inexistentes", async () => {
    const huge = [{ lat: "-22", lon: "-48", display_name: "SP", boundingbox: ["-25", "-19", "-53", "-44"], address: {} }]
    const c1 = createOsmClient({ userAgent: "x", fetch: fakeFetch(() => new Response(JSON.stringify(huge))) })
    await expect(c1.search({ keyword: "padaria", region: "São Paulo estado" })).rejects.toMatchObject({ code: "region_too_large" })
    const c2 = createOsmClient({ userAgent: "x", fetch: fakeFetch(() => new Response("[]")) })
    await expect(c2.search({ keyword: "padaria", region: "Lugar nenhum" })).rejects.toMatchObject({ code: "region_not_found" })
  })

  it("mapeia erros HTTP, timeout do Overpass e rede", async () => {
    const center = { latitude: 0, longitude: 0 }
    const sleep = async () => {}
    const c429 = createOsmClient({ userAgent: "x", sleep, fetch: fakeFetch(() => new Response("", { status: 429 })) })
    await expect(c429.search({ keyword: "padaria", center })).rejects.toMatchObject({ code: "rate_limited" })
    // 629: bloqueio/limite das instâncias da OSMF (Varnish)
    const c629 = createOsmClient({ userAgent: "x", sleep, fetch: fakeFetch(() => ({ ok: false, status: 629 }) as Response) })
    await expect(c629.search({ keyword: "padaria", center })).rejects.toMatchObject({ code: "rate_limited" })
    const remark = createOsmClient({ userAgent: "x", sleep, fetch: fakeFetch(() => new Response(JSON.stringify({ elements: [], remark: "runtime error: Query timed out" }))) })
    await expect(remark.search({ keyword: "padaria", center })).rejects.toMatchObject({ code: "timeout" })
    const net = createOsmClient({ userAgent: "x", sleep, fetch: vi.fn(async () => { throw new TypeError("fetch failed") }) })
    await expect(net.search({ keyword: "padaria", center })).rejects.toMatchObject({ code: "unavailable" })
  })

  it("tenta a próxima instância pública quando o Overpass está sobrecarregado", async () => {
    const urls: string[] = []
    const fetch = fakeFetch((url) => {
      urls.push(url)
      if (url.includes("overpass-api.de")) return new Response("", { status: 504 })
      return new Response(JSON.stringify(overpassOk), { status: 200 })
    })
    const client = createOsmClient({ userAgent: "x", fetch })
    const center = { latitude: -23.55, longitude: -46.63 }
    const r = await client.search({ keyword: "padaria", center })
    expect(r.places).toHaveLength(1)
    expect(urls).toEqual(["https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter"])

    // A instância que falhou vai para o fim da fila nos minutos seguintes.
    urls.length = 0
    await client.search({ keyword: "dentista", center })
    expect(urls).toEqual(["https://overpass.private.coffee/api/interpreter"])

    const only = fakeFetch(() => new Response("", { status: 504 }))
    const custom = createOsmClient({ userAgent: "x", fetch: only, sleep: async () => {}, overpassUrl: "https://meu-overpass.example/api/interpreter" })
    await expect(custom.search({ keyword: "padaria", center })).rejects.toMatchObject({ code: "busy" })
    expect(only).toHaveBeenCalledTimes(2)
  })

  it("aceita somente URLs https para os serviços", () => {
    expect(() => createOsmClient({ userAgent: "x", overpassUrl: "http://evil" })).toThrow()
  })
})
