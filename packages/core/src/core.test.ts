import { describe, expect, it, vi } from "vitest"
import { isSocialProfileUrl, normalizeWebsiteUrl, toE164 } from "./contact"
import {
  buildSearchBody,
  createPlacesClient,
  parsePlace,
  parseSearchResponse,
  PLACES_ENDPOINT,
  PLACES_FIELD_MASK,
  PlacesError,
} from "./places"
import { computeOpportunityScore, SCORE_VERSION, scoreBand } from "./scoring"

describe("contact", () => {
  it("converte telefone internacional para E.164", () => {
    expect(toE164("+55 11 99999-0001")).toBe("+5511999990001")
    expect(toE164("(11) 99999-0001")).toBeNull()
    expect(toE164("+0 123")).toBeNull()
    expect(toE164(null)).toBeNull()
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

describe("scoring", () => {
  it("pontua no máximo 100 para negócio sem site, com telefone e bem avaliado", () => {
    const result = computeOpportunityScore({ websiteUrl: null, hasPhone: true, rating: 4.8, ratingsCount: 250 })
    expect(result.score).toBe(100)
    expect(result.version).toBe(SCORE_VERSION)
    expect(result.breakdown.map((f) => f.key)).toEqual(["no_website", "has_phone", "rating", "reviews"])
  })

  it("rede social conta como oportunidade menor que ausência de site", () => {
    const social = computeOpportunityScore({ websiteUrl: "https://instagram.com/x", hasPhone: false, rating: null, ratingsCount: null })
    const none = computeOpportunityScore({ websiteUrl: null, hasPhone: false, rating: null, ratingsCount: null })
    expect(social.score).toBeLessThan(none.score)
    expect(social.score).toBeGreaterThan(0)
  })

  it("empresa com site próprio e sem sinais pontua zero", () => {
    expect(computeOpportunityScore({ websiteUrl: "https://a.com", hasPhone: false, rating: 3, ratingsCount: 2 }).score).toBe(0)
  })

  it("empresa fechada pontua zero", () => {
    const result = computeOpportunityScore({
      websiteUrl: null,
      hasPhone: true,
      rating: 5,
      ratingsCount: 500,
      businessStatus: "CLOSED_PERMANENTLY",
    })
    expect(result.score).toBe(0)
    expect(result.breakdown[0]?.key).toBe("closed")
  })

  it("classifica faixas", () => {
    expect(scoreBand(80)).toBe("high")
    expect(scoreBand(50)).toBe("medium")
    expect(scoreBand(10)).toBe("low")
  })
})

const rawPlace = {
  id: "ChIJ123",
  displayName: { text: "Padaria Bom Pão", languageCode: "pt-BR" },
  formattedAddress: "R. A, 10 - Centro, São Paulo - SP",
  addressComponents: [
    { longText: "São Paulo", shortText: "São Paulo", types: ["administrative_area_level_2", "political"] },
    { longText: "São Paulo", shortText: "SP", types: ["administrative_area_level_1", "political"] },
  ],
  location: { latitude: -23.55, longitude: -46.63 },
  internationalPhoneNumber: "+55 11 3333-4444",
  nationalPhoneNumber: "(11) 3333-4444",
  rating: 4.6,
  userRatingCount: 87,
  primaryType: "bakery",
  primaryTypeDisplayName: { text: "Padaria" },
  googleMapsUri: "https://maps.google.com/?cid=1",
  businessStatus: "OPERATIONAL",
}

describe("places", () => {
  it("normaliza um resultado válido", () => {
    const place = parsePlace(rawPlace)
    expect(place).toMatchObject({
      placeId: "ChIJ123",
      name: "Padaria Bom Pão",
      city: "São Paulo",
      state: "SP",
      phoneE164: "+551133334444",
      websiteUrl: null,
      category: "Padaria",
      businessStatus: "OPERATIONAL",
    })
    expect(place?.score.score).toBe(45 + 15 + 20 + 12)
  })

  it("descarta itens malformados e coordenadas inválidas", () => {
    expect(parsePlace({ id: "x" })).toBeNull()
    expect(parsePlace({ ...rawPlace, location: { latitude: 200, longitude: 0 } })?.latitude).toBeNull()
    expect(parsePlace({ ...rawPlace, websiteUri: "javascript:alert(1)" })?.websiteUrl).toBeNull()
    expect(parsePlace({ ...rawPlace, googleMapsUri: "http://evil" })?.googleMapsUrl).toBeNull()
    const result = parseSearchResponse({ places: [rawPlace, { bad: true }], nextPageToken: "tok" })
    expect(result.places).toHaveLength(1)
    expect(result.discarded).toBe(1)
    expect(result.nextPageToken).toBe("tok")
  })

  it("aceita resposta vazia", () => {
    expect(parseSearchResponse({})).toEqual({ places: [], nextPageToken: null, discarded: 0 })
    expect(() => parseSearchResponse({ places: "x" })).toThrow(PlacesError)
  })

  it("monta o corpo com viés de localização e limita o raio", () => {
    const body = buildSearchBody({ textQuery: "padaria", center: { latitude: 1, longitude: 2 }, radiusMeters: 999_999, minRating: 4.3 })
    expect(body).toMatchObject({
      textQuery: "padaria",
      pageSize: 20,
      languageCode: "pt-BR",
      regionCode: "BR",
      minRating: 4.5,
      locationBias: { circle: { center: { latitude: 1, longitude: 2 }, radius: 50_000 } },
    })
  })

  it("envia chave e FieldMask no cabeçalho e mapeia erros", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ places: [rawPlace] }), { status: 200 }))
    const client = createPlacesClient({ apiKey: "k", fetch: fetchMock })
    const result = await client.searchText({ textQuery: "padaria" })
    expect(result.places).toHaveLength(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe(PLACES_ENDPOINT)
    expect(init.headers).toMatchObject({ "X-Goog-Api-Key": "k", "X-Goog-FieldMask": PLACES_FIELD_MASK })

    const denied = createPlacesClient({ apiKey: "k", fetch: async () => new Response("{}", { status: 403 }) })
    await expect(denied.searchText({ textQuery: "x" })).rejects.toMatchObject({ code: "unauthorized" })
    const limited = createPlacesClient({ apiKey: "k", fetch: async () => new Response("{}", { status: 429 }) })
    await expect(limited.searchText({ textQuery: "x" })).rejects.toMatchObject({ code: "rate_limited" })
    const offline = createPlacesClient({
      apiKey: "k",
      fetch: async () => {
        throw new TypeError("fetch failed")
      },
    })
    await expect(offline.searchText({ textQuery: "x" })).rejects.toMatchObject({ code: "unavailable" })
  })
})
