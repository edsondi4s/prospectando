import { normalizeWebsiteUrl, toE164 } from "./contact"
import { computeOpportunityScore, type ScoreResult } from "./scoring"

/**
 * Cliente do Google Places API (New) — Text Search.
 * https://developers.google.com/maps/documentation/places/web-service/text-search
 *
 * - Somente servidor: recebe a chave por parâmetro, nunca lê variáveis públicas.
 * - Host fixo (sem SSRF), timeout, FieldMask mínimo.
 * - Resposta validada campo a campo; itens malformados são descartados.
 */

export const PLACES_ENDPOINT = "https://places.googleapis.com/v1/places:searchText"

export const PLACES_FIELDS = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.addressComponents",
  "places.location",
  "places.websiteUri",
  "places.nationalPhoneNumber",
  "places.internationalPhoneNumber",
  "places.rating",
  "places.userRatingCount",
  "places.primaryType",
  "places.primaryTypeDisplayName",
  "places.googleMapsUri",
  "places.businessStatus",
  "nextPageToken",
] as const

export const PLACES_FIELD_MASK = PLACES_FIELDS.join(",")

export const MAX_RADIUS_METERS = 50_000
export const PAGE_SIZE = 20

export interface PlacesSearchParams {
  textQuery: string
  center?: { latitude: number; longitude: number } | undefined
  radiusMeters?: number | undefined
  minRating?: number | undefined
  pageToken?: string | undefined
  languageCode?: string | undefined
  regionCode?: string | undefined
}

export type BusinessStatus = "OPERATIONAL" | "CLOSED_TEMPORARILY" | "CLOSED_PERMANENTLY"

export interface PlaceCandidate {
  placeId: string
  name: string
  address: string | null
  city: string | null
  state: string | null
  latitude: number | null
  longitude: number | null
  websiteUrl: string | null
  phoneE164: string | null
  phoneDisplay: string | null
  rating: number | null
  ratingsCount: number | null
  googleMapsUrl: string | null
  category: string | null
  primaryType: string | null
  businessStatus: BusinessStatus | null
  score: ScoreResult
}

export interface PlacesSearchResult {
  places: PlaceCandidate[]
  nextPageToken: string | null
  discarded: number
}

export type PlacesErrorCode = "invalid_request" | "unauthorized" | "rate_limited" | "unavailable" | "invalid_response"

export class PlacesError extends Error {
  constructor(
    readonly code: PlacesErrorCode,
    readonly status: number | null,
    message: string,
  ) {
    super(message)
    this.name = "PlacesError"
  }
}

type FetchLike = (input: string, init: RequestInit) => Promise<Response>

export interface PlacesClientOptions {
  apiKey: string
  fetch?: FetchLike
  timeoutMs?: number
}

export interface PlacesClient {
  searchText(params: PlacesSearchParams): Promise<PlacesSearchResult>
}

export function buildSearchBody(params: PlacesSearchParams): Record<string, unknown> {
  const body: Record<string, unknown> = {
    textQuery: params.textQuery,
    pageSize: PAGE_SIZE,
    languageCode: params.languageCode ?? "pt-BR",
    regionCode: params.regionCode ?? "BR",
  }
  if (params.center) {
    body.locationBias = {
      circle: {
        center: params.center,
        radius: Math.min(Math.max(params.radiusMeters ?? 5_000, 100), MAX_RADIUS_METERS),
      },
    }
  }
  if (params.minRating !== undefined) body.minRating = Math.round(params.minRating * 2) / 2
  if (params.pageToken) body.pageToken = params.pageToken
  return body
}

export function createPlacesClient(options: PlacesClientOptions): PlacesClient {
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init))
  const timeoutMs = options.timeoutMs ?? 10_000

  return {
    async searchText(params) {
      let response: Response
      try {
        response = await doFetch(PLACES_ENDPOINT, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-Goog-Api-Key": options.apiKey,
            "X-Goog-FieldMask": PLACES_FIELD_MASK,
          },
          body: JSON.stringify(buildSearchBody(params)),
          signal: AbortSignal.timeout(timeoutMs),
          redirect: "error",
        })
      } catch (error) {
        throw new PlacesError("unavailable", null, error instanceof Error ? error.message : "network error")
      }

      if (!response.ok) {
        const code: PlacesErrorCode =
          response.status === 400
            ? "invalid_request"
            : response.status === 401 || response.status === 403
              ? "unauthorized"
              : response.status === 429
                ? "rate_limited"
                : "unavailable"
        throw new PlacesError(code, response.status, `Places API respondeu ${response.status}`)
      }

      let json: unknown
      try {
        json = await response.json()
      } catch {
        throw new PlacesError("invalid_response", response.status, "Resposta não é JSON")
      }
      return parseSearchResponse(json)
    },
  }
}

// --- Validação da resposta -------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function str(value: unknown, max = 512): string | null {
  return typeof value === "string" && value.trim() !== "" && value.length <= max ? value.trim() : null
}

function num(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

function addressPart(components: unknown, type: string, short = false): string | null {
  if (!Array.isArray(components)) return null
  for (const component of components) {
    if (!isRecord(component) || !Array.isArray(component.types)) continue
    if (component.types.includes(type)) return str(short ? component.shortText : component.longText, 120)
  }
  return null
}

const BUSINESS_STATUSES: readonly BusinessStatus[] = ["OPERATIONAL", "CLOSED_TEMPORARILY", "CLOSED_PERMANENTLY"]

export function parsePlace(raw: unknown): PlaceCandidate | null {
  if (!isRecord(raw)) return null
  const placeId = str(raw.id)
  const name = isRecord(raw.displayName) ? str(raw.displayName.text, 200) : null
  if (!placeId || !name) return null

  const location = isRecord(raw.location) ? raw.location : null
  const latitude = location ? num(location.latitude) : null
  const longitude = location ? num(location.longitude) : null
  const validCoords =
    latitude !== null && longitude !== null && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180

  const rating = num(raw.rating)
  const ratingsCount = num(raw.userRatingCount)
  const websiteUrl = normalizeWebsiteUrl(str(raw.websiteUri, 2048))
  const phoneE164 = toE164(str(raw.internationalPhoneNumber, 40))
  const phoneDisplay = str(raw.nationalPhoneNumber, 40) ?? str(raw.internationalPhoneNumber, 40)
  const mapsUrl = str(raw.googleMapsUri, 2048)
  const statusRaw = str(raw.businessStatus, 40)
  const businessStatus = BUSINESS_STATUSES.find((status) => status === statusRaw) ?? null
  const category = isRecord(raw.primaryTypeDisplayName) ? str(raw.primaryTypeDisplayName.text, 120) : null

  const normalizedRating = rating !== null && rating >= 0 && rating <= 5 ? Math.round(rating * 10) / 10 : null
  const normalizedCount = ratingsCount !== null && ratingsCount >= 0 ? Math.trunc(ratingsCount) : null

  return {
    placeId,
    name,
    address: str(raw.formattedAddress, 400),
    city: addressPart(raw.addressComponents, "administrative_area_level_2") ?? addressPart(raw.addressComponents, "locality"),
    state: addressPart(raw.addressComponents, "administrative_area_level_1", true),
    latitude: validCoords ? latitude : null,
    longitude: validCoords ? longitude : null,
    websiteUrl,
    phoneE164,
    phoneDisplay,
    rating: normalizedRating,
    ratingsCount: normalizedCount,
    googleMapsUrl: mapsUrl?.startsWith("https://") ? mapsUrl : null,
    category,
    primaryType: str(raw.primaryType, 80),
    businessStatus,
    score: computeOpportunityScore({
      websiteUrl,
      hasPhone: phoneE164 !== null,
      rating: normalizedRating,
      ratingsCount: normalizedCount,
      businessStatus,
    }),
  }
}

export function parseSearchResponse(json: unknown): PlacesSearchResult {
  if (!isRecord(json)) throw new PlacesError("invalid_response", null, "Resposta inesperada")
  const rawPlaces = json.places === undefined ? [] : json.places
  if (!Array.isArray(rawPlaces)) throw new PlacesError("invalid_response", null, "Campo places inválido")

  const places: PlaceCandidate[] = []
  let discarded = 0
  for (const raw of rawPlaces) {
    const parsed = parsePlace(raw)
    if (parsed) places.push(parsed)
    else discarded += 1
  }
  return { places, nextPageToken: str(json.nextPageToken, 2048), discarded }
}
