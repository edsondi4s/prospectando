import { normalizeWebsiteUrl, phoneToE164 } from "./contact"
import { matchNiches, NICHE_CATALOG, normalizeTerm } from "./niches"
import { computeOpportunityScore, type ScoreResult } from "./scoring"

export { matchNiches, NICHE_CATALOG, normalizeTerm }

/**
 * Prospecção com dados abertos do OpenStreetMap (sem chave de API).
 *
 * - Geocodificação da região: Nominatim (https://operations.osmfoundation.org/policies/nominatim/)
 *   — no máximo 1 requisição/s, User-Agent identificando o app, resultados em cache.
 * - Busca de empresas: Overpass API (https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances)
 *   — consultas pequenas (raio/bbox limitados, timeout e maxsize baixos, limite de resultados).
 * - Somente servidor. Hosts vêm da configuração do operador (padrão: instâncias públicas);
 *   o usuário nunca escolhe a URL. Termos do usuário entram na consulta escapados.
 * - Dados © colaboradores do OpenStreetMap, licença ODbL: a UI deve exibir a atribuição.
 */

export const DEFAULT_OVERPASS_URL = "https://overpass-api.de/api/interpreter"
/**
 * Instâncias públicas usadas em sequência quando a anterior está sobrecarregada
 * (timeout, 429, 5xx). Com OVERPASS_URL configurado, só ela é usada.
 */
export const PUBLIC_OVERPASS_URLS = [
  DEFAULT_OVERPASS_URL,
  "https://overpass.private.coffee/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
] as const
/** Pausa antes da segunda rodada, quando todas as instâncias falharam por instabilidade. */
export const OVERPASS_RETRY_DELAY_MS = 2_000
/** Falhas passageiras (da instância, não da consulta): vale tentar de novo. */
const TRANSIENT: ReadonlySet<OsmErrorCode> = new Set(["busy", "unavailable", "rate_limited", "invalid_response"])
export const DEFAULT_NOMINATIM_URL = "https://nominatim.openstreetmap.org"
export const OSM_ATTRIBUTION = "© colaboradores do OpenStreetMap (ODbL)"
export const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright"

export const MAX_RADIUS_METERS = 50_000
/** Maior lado aceito para a área de uma região digitada (~130 km). Estados inteiros são recusados. */
export const MAX_REGION_SPAN_DEGREES = 1.2
export const MAX_RESULTS = 100
const OVERPASS_FETCH_LIMIT = 400
/** Limite que a consulta pede ao Overpass (raio, caixa); o cliente espera mais (fila do servidor). */
const OVERPASS_QUERY_TIMEOUT_S = 20
/** Margem para a fila do Overpass: o cliente não desiste antes do servidor responder. */
const OVERPASS_QUEUE_MARGIN_MS = 15_000
/** Sem resposta da instância nesse prazo, a próxima começa em paralelo (vale a primeira). */
export const OVERPASS_HEDGE_DELAY_MS = 6_000

/**
 * Quantos elementos pedir ao Overpass para entregar `maxResults` leads: uma folga
 * para ordenar pelos mais promissores e descartar itens sem nome ou fora do raio,
 * sem baixar 400 elementos quando o usuário quer 10.
 */
export function fetchLimitFor(maxResults: number): number {
  return Math.min(Math.max(Math.round(maxResults) * 4, 40), OVERPASS_FETCH_LIMIT)
}

function clampResults(maxResults: number | undefined): number {
  return Math.min(Math.max(Math.round(maxResults ?? MAX_RESULTS), 1), MAX_RESULTS)
}

/** Chaves que identificam um estabelecimento comercial ou de serviço no OSM. */
const BUSINESS_KEYS = ["shop", "amenity", "craft", "office", "healthcare", "tourism", "leisure"] as const

// --- Construção segura da consulta ---------------------------------------------------

const ACCENT_CLASSES: Record<string, string> = {
  a: "[aáàâãä]",
  e: "[eéèêë]",
  i: "[iíìîï]",
  o: "[oóòôõö]",
  u: "[uúùûü]",
  c: "[cç]",
}

/**
 * Converte o termo do usuário em uma regex segura para o Overpass: somente letras,
 * dígitos e espaços sobrevivem; vogais e "c" aceitam variantes acentuadas.
 */
export function accentInsensitivePattern(keyword: string): string | null {
  const clean = normalizeTerm(keyword)
  if (clean.length < 3) return null
  return clean
    .split("")
    .map((ch) => (ch === " " ? "[ -]" : (ACCENT_CLASSES[ch] ?? ch)))
    .join("")
}

/** Valores de tag vêm só do catálogo, mas são validados mesmo assim. */
function safeTagToken(value: string): string {
  if (!/^[a-z0-9_:]+$/.test(value)) throw new Error(`tag inválida: ${value}`)
  return value
}

export type SearchArea =
  | { kind: "around"; latitude: number; longitude: number; radiusMeters: number }
  | { kind: "bbox"; south: number; west: number; north: number; east: number }
  /** Limite administrativo do OSM: município pelo código IBGE ou estado pelo ISO 3166-2. */
  | { kind: "admin"; tag: "IBGE:GEOCODIGO" | "ISO3166-2"; value: string }

/** Município (código IBGE de 7 dígitos) ou estado (sigla da UF) escolhido no autocomplete. */
export type AdminRegion = { kind: "city"; ibge: number; name: string; uf: string } | { kind: "state"; uf: string; name: string }

export function adminArea(region: AdminRegion): Extract<SearchArea, { kind: "admin" }> {
  if (!/^[A-Z]{2}$/.test(region.uf)) throw new OsmError("invalid_request", "UF inválida")
  if (region.kind === "state") return { kind: "admin", tag: "ISO3166-2", value: `BR-${region.uf}` }
  if (!Number.isInteger(region.ibge) || region.ibge < 1_000_000 || region.ibge > 9_999_999) throw new OsmError("invalid_request", "Código IBGE inválido")
  return { kind: "admin", tag: "IBGE:GEOCODIGO", value: String(region.ibge) }
}

function coord(n: number): string {
  if (!Number.isFinite(n)) throw new Error("coordenada inválida")
  return n.toFixed(6)
}

export function clampRadius(meters: number): number {
  return Math.round(Math.min(Math.max(meters, 100), MAX_RADIUS_METERS))
}

/** Caixa que envolve o círculo (centro + raio). */
export function circleBbox(latitude: number, longitude: number, radiusMeters: number): { south: number; west: number; north: number; east: number } {
  const dLat = radiusMeters / 111_320
  const dLon = radiusMeters / (111_320 * Math.max(Math.cos((latitude * Math.PI) / 180), 0.01))
  return { south: latitude - dLat, west: longitude - dLon, north: latitude + dLat, east: longitude + dLon }
}

/** Distância em metros (haversine). */
export function distanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180
  const dLat = (lat2 - lat1) * rad
  const dLon = (lon2 - lon1) * rad
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(a)))
}

/**
 * O raio vira uma caixa (filtro espacial mais barato do Overpass, usa o índice);
 * o corte exato pela distância é feito depois, em parseOverpassResponse.
 */
export function areaFilter(area: SearchArea): string {
  if (area.kind === "admin") return "(area.r)"
  const box = area.kind === "around" ? circleBbox(area.latitude, area.longitude, clampRadius(area.radiusMeters)) : area
  return `(${coord(box.south)},${coord(box.west)},${coord(box.north)},${coord(box.east)})`
}

/**
 * Consulta Overpass. Desempenho importa: filtros por valor exato usam o índice de
 * tags e a área é aplicada junto; regex no nome NÃO pode ser o primeiro filtro (o
 * Overpass varreria o índice global de nomes). Por isso a busca pelo nome só roda
 * quando o termo não é um nicho do catálogo, e apenas sobre estabelecimentos já
 * restritos à área.
 */
export function buildOverpassQuery(keyword: string, area: SearchArea, maxResults: number = MAX_RESULTS): string {
  const where = areaFilter(area)
  let header = `[out:json][timeout:${OVERPASS_QUERY_TIMEOUT_S}][maxsize:33554432];`
  if (area.kind === "admin") {
    if (!/^(\d{7}|BR-[A-Z]{2})$/.test(area.value)) throw new OsmError("invalid_request", "Região inválida")
    const timeout = area.tag === "ISO3166-2" ? 90 : 40
    // O ".r out ids" devolve a própria área: sem ela, o limite não existe no OSM.
    header = `[out:json][timeout:${timeout}][maxsize:67108864];area["boundary"="administrative"]["${area.tag}"="${area.value}"]->.r;.r out ids;`
  }
  const footer = `out center tags qt ${fetchLimitFor(clampResults(maxResults))};`
  const niches = matchNiches(keyword)

  if (niches.length === 0 && area.kind === "admin" && area.tag === "ISO3166-2") {
    throw new OsmError("niche_required", "Busca no estado inteiro exige um nicho do catálogo.")
  }

  if (niches.length > 0) {
    const statements: string[] = []
    for (const entry of niches) {
      for (const filter of entry.filters) {
        const cuisine = filter.cuisine ? `["cuisine"~"${filter.cuisine.map(safeTagToken).join("|")}"]` : ""
        for (const value of filter.values) {
          statements.push(`nwr["${safeTagToken(filter.key)}"="${safeTagToken(value)}"]${cuisine}["name"]${where};`)
        }
      }
    }
    return `${header}(${[...new Set(statements)].join("")});${footer}`
  }

  const pattern = accentInsensitivePattern(keyword)
  if (!pattern) throw new OsmError("invalid_request", "Termo de busca muito curto.")
  const businesses = BUSINESS_KEYS.map((key) => `nwr["${key}"]["name"]${where};`).join("")
  return `${header}(${businesses})->.biz;nwr.biz["name"~"${pattern}",i];${footer}`
}

// --- Resultado -----------------------------------------------------------------------

export interface OsmCandidate {
  /** Identificador estável no OSM: "node/123", "way/456" ou "relation/789". */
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
  email: string | null
  category: string | null
  primaryType: string | null
  openingHours: string | null
  osmUrl: string
  score: ScoreResult
}

export interface OsmSearchResult {
  places: OsmCandidate[]
  /** Total encontrado antes do corte em MAX_RESULTS. */
  total: number
  discarded: number
  /** Nome legível da região usada (quando veio de texto). */
  regionLabel: string | null
  /** Área efetivamente buscada, para o mapa mostrar o que foi consultado. */
  area: ResultArea | null
}

export type ResultArea =
  | { kind: "circle"; latitude: number; longitude: number; radiusMeters: number }
  | { kind: "bbox"; south: number; west: number; north: number; east: number }

export type OsmErrorCode =
  | "invalid_request"
  | "region_not_found"
  | "region_too_large"
  | "niche_required"
  | "busy"
  | "rate_limited"
  | "timeout"
  | "unavailable"
  | "invalid_response"

export interface OverpassAttempt {
  url: string
  code: OsmErrorCode
  status: number | null
  ms: number
}

export class OsmError extends Error {
  /** Tentativas por instância (para o log; nunca exibido ao usuário). */
  attempts: OverpassAttempt[] = []
  constructor(
    readonly code: OsmErrorCode,
    message: string,
    readonly status: number | null = null,
  ) {
    super(message)
    this.name = "OsmError"
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function str(value: unknown, max = 512): string | null {
  return typeof value === "string" && value.trim() !== "" && value.length <= max ? value.trim() : null
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value
  if (typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) return Number(value)
  return null
}

const EMAIL_RE = /^[^\s@<>()",;]+@[^\s@<>()",;]+\.[a-z]{2,}$/i

function firstEmail(value: string | null): string | null {
  if (!value) return null
  for (const part of value.split(/[;,\s]+/)) {
    const candidate = part.trim().replace(/^mailto:/i, "")
    if (candidate.length <= 254 && EMAIL_RE.test(candidate)) return candidate.toLowerCase()
  }
  return null
}

function socialUrl(value: string | null, host: string): string | null {
  if (!value) return null
  if (/^https?:\/\//i.test(value)) return normalizeWebsiteUrl(value)
  const handle = value.replace(/^@/, "").trim()
  return /^[A-Za-z0-9_.-]{1,60}$/.test(handle) ? `https://${host}/${handle}` : null
}

/** Site próprio tem prioridade; perfis sociais entram como "apenas rede social". */
function websiteFrom(tags: Record<string, unknown>): string | null {
  const own = [tags.website, tags["contact:website"], tags.url]
    .map((v) => normalizeWebsiteUrl(str(v, 2048)?.split(";")[0]))
    .find((v) => v !== null)
  if (own) return own
  return (
    socialUrl(str(tags["contact:instagram"], 200), "instagram.com") ??
    socialUrl(str(tags["contact:facebook"], 200), "facebook.com") ??
    null
  )
}

function categoryFrom(tags: Record<string, unknown>): { category: string | null; primaryType: string | null } {
  for (const entry of NICHE_CATALOG) {
    for (const filter of entry.filters) {
      const value = str(tags[filter.key], 80)
      if (!value || !filter.values.includes(value)) continue
      if (filter.cuisine && !filter.cuisine.some((c) => (str(tags.cuisine, 200) ?? "").split(";").includes(c))) continue
      return { category: entry.label, primaryType: `${filter.key}=${value}` }
    }
  }
  for (const key of BUSINESS_KEYS) {
    const value = str(tags[key], 80)
    if (value) return { category: value.replaceAll("_", " "), primaryType: `${key}=${value}` }
  }
  return { category: null, primaryType: null }
}

const OSM_TYPES = ["node", "way", "relation"] as const

export interface RegionContext {
  city: string | null
  state: string | null
}

export function parseElement(raw: unknown, region: RegionContext = { city: null, state: null }): OsmCandidate | null {
  if (!isRecord(raw) || !isRecord(raw.tags)) return null
  const type = OSM_TYPES.find((t) => t === raw.type)
  const id = num(raw.id)
  const tags = raw.tags
  const name = str(tags.name, 200)
  if (!type || id === null || !Number.isInteger(id) || id <= 0 || !name) return null
  // Estabelecimentos desativados ou vagos no OSM.
  if (tags.shop === "vacant" || tags["disused:shop"] || tags["disused:amenity"]) return null

  const point = type === "node" ? raw : isRecord(raw.center) ? raw.center : null
  const lat = point ? num(point.lat) : null
  const lon = point ? num(point.lon) : null
  const validCoords = lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180

  const street = str(tags["addr:street"], 200)
  const number = str(tags["addr:housenumber"], 20)
  const suburb = str(tags["addr:suburb"], 120) ?? str(tags["addr:neighbourhood"], 120)
  const fullAddress = str(tags["addr:full"], 400)
  const address = fullAddress ?? (street ? [number ? `${street}, ${number}` : street, suburb].filter(Boolean).join(" - ") : null)

  const phoneRaw = str(tags.phone, 120) ?? str(tags["contact:phone"], 120) ?? str(tags["contact:mobile"], 120)
  const phoneE164 = phoneToE164(phoneRaw)
  const websiteUrl = websiteFrom(tags)
  const email = firstEmail(str(tags.email, 254) ?? str(tags["contact:email"], 254))
  const { category, primaryType } = categoryFrom(tags)
  const placeId = `${type}/${id}`

  return {
    placeId,
    name,
    address: address ? address.slice(0, 400) : null,
    city: str(tags["addr:city"], 120) ?? region.city,
    state: str(tags["addr:state"], 80) ?? region.state,
    latitude: validCoords ? lat : null,
    longitude: validCoords ? lon : null,
    websiteUrl,
    phoneE164,
    phoneDisplay: phoneRaw ? (phoneRaw.split(/[;/]/)[0] ?? "").trim().slice(0, 40) : null,
    email,
    category,
    primaryType,
    openingHours: str(tags.opening_hours, 255),
    osmUrl: `https://www.openstreetmap.org/${placeId}`,
    score: computeOpportunityScore({
      websiteUrl,
      hasPhone: phoneE164 !== null,
      hasEmail: email !== null,
      hasAddress: address !== null,
    }),
  }
}

function distanceSq(a: { latitude: number | null; longitude: number | null }, lat: number, lon: number): number {
  if (a.latitude === null || a.longitude === null) return Number.POSITIVE_INFINITY
  const dy = a.latitude - lat
  const dx = (a.longitude - lon) * Math.cos((lat * Math.PI) / 180)
  return dx * dx + dy * dy
}

export function parseOverpassResponse(
  json: unknown,
  options: {
    center?: { latitude: number; longitude: number } | undefined
    region?: RegionContext
    radiusMeters?: number | undefined
    maxResults?: number | undefined
  } = {},
): Omit<OsmSearchResult, "regionLabel" | "area"> {
  if (!isRecord(json) || !Array.isArray(json.elements)) throw new OsmError("invalid_response", "Resposta inesperada do Overpass")
  const seen = new Set<string>()
  const places: OsmCandidate[] = []
  let discarded = 0
  for (const raw of json.elements) {
    if (isRecord(raw) && raw.type === "area") continue
    const parsed = parseElement(raw, options.region)
    if (!parsed) {
      discarded += 1
      continue
    }
    if (seen.has(parsed.placeId)) continue
    if (options.radiusMeters !== undefined && options.center) {
      const { latitude, longitude } = parsed
      if (latitude === null || longitude === null) continue
      if (distanceMeters(options.center.latitude, options.center.longitude, latitude, longitude) > options.radiusMeters) continue
    }
    seen.add(parsed.placeId)
    places.push(parsed)
  }
  const center = options.center
  // Mais promissores primeiro; empate decidido pela distância ao centro.
  places.sort((a, b) => b.score.score - a.score.score || (center ? distanceSq(a, center.latitude, center.longitude) - distanceSq(b, center.latitude, center.longitude) : 0))
  return { places: places.slice(0, clampResults(options.maxResults)), total: places.length, discarded }
}

// --- Geocodificação (Nominatim) ------------------------------------------------------

export interface GeocodedRegion {
  label: string
  latitude: number
  longitude: number
  bbox: { south: number; west: number; north: number; east: number }
  city: string | null
  state: string | null
}

export function parseNominatimResponse(json: unknown): GeocodedRegion | null {
  if (!Array.isArray(json)) throw new OsmError("invalid_response", "Resposta inesperada do Nominatim")
  const first: unknown = json[0]
  if (!isRecord(first)) return null
  const lat = num(first.lat)
  const lon = num(first.lon)
  const box = Array.isArray(first.boundingbox) ? first.boundingbox.map(num) : []
  const [south, north, west, east] = box
  if (lat === null || lon === null || south == null || north == null || west == null || east == null) return null
  const address = isRecord(first.address) ? first.address : {}
  const iso = str(address["ISO3166-2-lvl4"], 10)
  return {
    label: str(first.display_name, 300) ?? "",
    latitude: lat,
    longitude: lon,
    bbox: { south, west, north, east },
    city: str(address.city, 120) ?? str(address.town, 120) ?? str(address.village, 120) ?? str(address.municipality, 120),
    state: iso?.startsWith("BR-") ? iso.slice(3) : str(address.state, 80),
  }
}

// --- Cliente -------------------------------------------------------------------------

type FetchLike = (input: string, init: RequestInit) => Promise<Response>

export interface OsmClientOptions {
  /** Identifica a aplicação, exigido pelas políticas de uso do OSM. */
  userAgent: string
  overpassUrl?: string
  nominatimUrl?: string
  fetch?: FetchLike
  timeoutMs?: number
  /** Intervalo mínimo entre chamadas ao Nominatim (padrão 1100 ms, política: 1/s). */
  nominatimIntervalMs?: number
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

export interface OsmSearchParams {
  keyword: string
  region?: string | undefined
  center?: { latitude: number; longitude: number } | undefined
  radiusMeters?: number | undefined
  /** Cidade ou estado escolhido no autocomplete; tem prioridade sobre `region`. */
  admin?: AdminRegion | undefined
  /** Quantidade de leads desejada (1–100; padrão 100). Também limita o que é pedido ao Overpass. */
  limit?: number | undefined
}

export interface AdminBoundary {
  latitude: number
  longitude: number
  bbox: { south: number; west: number; north: number; east: number }
  /** Contorno simplificado (anéis externos, [lat, lon]); null se indisponível ou grande demais. */
  outline: [number, number][][] | null
}

export interface OsmClient {
  search(params: OsmSearchParams): Promise<OsmSearchResult>
  geocode(region: string): Promise<GeocodedRegion | null>
  /** Localiza a cidade ou o estado escolhido (Nominatim, consulta estruturada, com cache). */
  resolveAdmin(region: AdminRegion): Promise<AdminBoundary | null>
}

const MAX_OUTLINE_POINTS = 4000

/** Converte o GeoJSON do Nominatim em anéis [lat, lon]; ignora buracos. */
export function parseOutline(geojson: unknown): [number, number][][] | null {
  if (!isRecord(geojson) || !Array.isArray(geojson.coordinates)) return null
  const polygons: unknown[] = geojson.type === "Polygon" ? [geojson.coordinates] : geojson.type === "MultiPolygon" ? geojson.coordinates : []
  const rings: [number, number][][] = []
  let total = 0
  for (const polygon of polygons) {
    if (!Array.isArray(polygon) || !Array.isArray(polygon[0])) continue
    const ring: [number, number][] = []
    for (const point of polygon[0] as unknown[]) {
      if (!Array.isArray(point)) continue
      const lon = num(point[0])
      const lat = num(point[1])
      if (lat === null || lon === null || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue
      ring.push([lat, lon])
    }
    total += ring.length
    if (total > MAX_OUTLINE_POINTS) return null
    if (ring.length >= 3) rings.push(ring)
  }
  return rings.length > 0 ? rings : null
}

export function parseAdminBoundary(json: unknown): AdminBoundary | null {
  const region = parseNominatimResponse(json)
  if (!region || !Array.isArray(json)) return null
  const first: unknown = json[0]
  return {
    latitude: region.latitude,
    longitude: region.longitude,
    bbox: region.bbox,
    outline: isRecord(first) ? parseOutline(first.geojson) : null,
  }
}

function requireHttps(url: string, label: string): string {
  const parsed = new URL(url)
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error(`${label} deve ser uma URL https`)
  return parsed.toString().replace(/\/$/, "")
}

const GEOCODE_TTL_MS = 24 * 60 * 60 * 1000
/** Mesma consulta em até 10 min reaproveita o resultado (alivia as instâncias públicas). */
const RESULT_TTL_MS = 10 * 60 * 1000
const RESULT_CACHE_MAX = 100
const UNHEALTHY_MS = 3 * 60 * 1000
const NOMINATIM_TIMEOUT_MS = 15_000
const GEOCODE_CACHE_MAX = 500

/** Classifica uma página de erro (não JSON) devolvida por uma instância pública. */
export function classifyErrorPage(text: string): OsmErrorCode {
  const t = text.slice(0, 4000)
  if (/too many requests|rate.?limit|quota/i.test(t)) return "rate_limited"
  if (/timed out|timeout|too busy|overload|dispatcher|try again later|load|504|502|503/i.test(t)) return "busy"
  return "invalid_response"
}

export function createOsmClient(options: OsmClientOptions): OsmClient {
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init))
  const timeoutMs = options.timeoutMs ?? OVERPASS_QUERY_TIMEOUT_S * 1000 + OVERPASS_QUEUE_MARGIN_MS
  const overpassUrls = options.overpassUrl
    ? [requireHttps(options.overpassUrl, "OVERPASS_URL")]
    : PUBLIC_OVERPASS_URLS.map((url) => requireHttps(url, "OVERPASS_URL"))
  const nominatimUrl = requireHttps(options.nominatimUrl ?? DEFAULT_NOMINATIM_URL, "NOMINATIM_URL")
  const now = options.now ?? (() => Date.now())
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const interval = options.nominatimIntervalMs ?? 1100
  const cache = new Map<string, { at: number; value: GeocodedRegion | null }>()
  let nominatimQueue: Promise<unknown> = Promise.resolve()
  let lastNominatim = Number.NEGATIVE_INFINITY

  async function request(url: string, init: RequestInit, service: string, requestTimeoutMs = timeoutMs, cancel?: AbortSignal): Promise<unknown> {
    let response: Response
    try {
      response = await doFetch(url, {
        ...init,
        headers: { "User-Agent": options.userAgent, Accept: "application/json", ...(init.headers ?? {}) },
        signal: cancel ? AbortSignal.any([AbortSignal.timeout(requestTimeoutMs), cancel]) : AbortSignal.timeout(requestTimeoutMs),
        redirect: "error",
      })
    } catch (error) {
      // Sem resposta no prazo: instância pública sobrecarregada (não é a consulta).
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
      throw new OsmError(timedOut ? "busy" : "unavailable", `${service}: ${error instanceof Error ? error.message : "falha de rede"}`)
    }
    if (!response.ok) {
      const code: OsmErrorCode =
        response.status === 400 ? "invalid_request" : response.status === 429 || response.status === 403 || response.status === 629 ? "rate_limited" : response.status === 504 ? "busy" : "unavailable"
      throw new OsmError(code, `${service} respondeu ${response.status}`, response.status)
    }
    const text = await response.text().catch(() => "")
    try {
      return JSON.parse(text) as unknown
    } catch {
      // Instâncias sobrecarregadas às vezes respondem 200 com uma página de erro (HTML/XML).
      throw new OsmError(classifyErrorPage(text), `${service}: resposta não é JSON`, response.status)
    }
  }

  /** Serializa as chamadas do processo e respeita 1 requisição/s (política do Nominatim). */
  function nominatim(params: Record<string, string>): Promise<unknown> {
    const run = nominatimQueue.then(async () => {
      const query = new URLSearchParams({ format: "jsonv2", limit: "1", countrycodes: "br", "accept-language": "pt-BR", ...params })
      // Até 3 tentativas em falhas passageiras, respeitando o intervalo mínimo entre chamadas.
      for (let attempt = 0; ; attempt++) {
        const wait = lastNominatim + interval * (attempt + 1) - now()
        if (wait > 0) await sleep(wait)
        lastNominatim = now()
        try {
          return await request(`${nominatimUrl}/search?${query.toString()}`, { method: "GET" }, "Nominatim", NOMINATIM_TIMEOUT_MS)
        } catch (error) {
          if (attempt >= 2 || !(error instanceof OsmError) || !TRANSIENT.has(error.code) || error.code === "invalid_response") throw error
        }
      }
    })
    nominatimQueue = run.catch(() => undefined)
    return run
  }

  function cached<T>(store: Map<string, { at: number; value: T }>, key: string): { value: T } | null {
    const hit = store.get(key)
    return hit && now() - hit.at < GEOCODE_TTL_MS ? { value: hit.value } : null
  }

  function remember<T>(store: Map<string, { at: number; value: T }>, key: string, value: T) {
    if (store.size >= GEOCODE_CACHE_MAX) store.delete(store.keys().next().value as string)
    store.set(key, { at: now(), value })
  }

  async function geocode(region: string): Promise<GeocodedRegion | null> {
    const key = normalizeTerm(region)
    if (!key) return null
    const hit = cached(cache, key)
    if (hit) return hit.value
    const value = parseNominatimResponse(await nominatim({ q: region, addressdetails: "1", featureType: "settlement" }))
    remember(cache, key, value)
    return value
  }

  const boundaryCache = new Map<string, { at: number; value: AdminBoundary | null }>()

  async function resolveAdmin(region: AdminRegion): Promise<AdminBoundary | null> {
    if (!/^[A-Z]{2}$/.test(region.uf)) throw new OsmError("invalid_request", "UF inválida")
    const key = region.kind === "city" ? `city:${region.ibge}` : `state:${region.uf}`
    const hit = cached(boundaryCache, key)
    if (hit) return hit.value
    const stateName = region.kind === "state" ? region.name : region.uf
    const params: Record<string, string> =
      region.kind === "city"
        ? { city: region.name, state: stateName, country: "Brasil", polygon_geojson: "1", polygon_threshold: "0.001" }
        : { state: region.name, country: "Brasil", polygon_geojson: "1", polygon_threshold: "0.01" }
    const value = parseAdminBoundary(await nominatim(params))
    remember(boundaryCache, key, value)
    return value
  }

  /** Instância que falhou por carga fica no fim da fila por alguns minutos. */
  const unhealthyUntil = new Map<string, number>()
  const resultCache = new Map<string, { at: number; value: unknown }>()

  async function attemptOverpass(url: string, body: string, requestTimeoutMs: number, cancel: AbortSignal): Promise<unknown> {
    const json = await request(
      url,
      { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body },
      "Overpass",
      requestTimeoutMs,
      cancel,
    )
    if (isRecord(json) && typeof json.remark === "string" && /timed out|out of memory/i.test(json.remark)) {
      throw new OsmError("timeout", "A busca demorou demais")
    }
    if (!isRecord(json) || !Array.isArray(json.elements)) throw new OsmError("invalid_response", "Resposta inesperada do Overpass")
    return json
  }

  /**
   * Instâncias em sequência escalonada: a próxima começa quando a anterior falha
   * ou demora mais que OVERPASS_HEDGE_DELAY_MS; a primeira resposta válida vence
   * e as demais são canceladas. Instâncias que falharam há pouco vão para o fim.
   */
  async function runOverpass(query: string, requestTimeoutMs: number): Promise<unknown> {
    const hit = resultCache.get(query)
    if (hit && now() - hit.at < RESULT_TTL_MS) return hit.value
    const body = new URLSearchParams({ data: query }).toString()
    const attempts: OverpassAttempt[] = []
    const started = Date.now()
    const ordered = [...overpassUrls].sort((a, b) => Number((unhealthyUntil.get(a) ?? 0) > now()) - Number((unhealthyUntil.get(b) ?? 0) > now()))

    let json: unknown
    try {
      json = await race(ordered, body, requestTimeoutMs, attempts, started)
    } catch (error) {
      // Todas falharam por instabilidade: uma segunda rodada depois de uma pausa curta.
      if (!(error instanceof OsmError) || !TRANSIENT.has(error.code)) throw error
      await sleep(OVERPASS_RETRY_DELAY_MS)
      json = await race([...overpassUrls], body, requestTimeoutMs, attempts, started)
    }

    if (resultCache.size >= RESULT_CACHE_MAX) resultCache.delete(resultCache.keys().next().value as string)
    resultCache.set(query, { at: now(), value: json })
    return json
  }

  /** Uma rodada pelas instâncias (ver runOverpass). */
  function race(ordered: string[], body: string, requestTimeoutMs: number, attempts: OverpassAttempt[], started: number): Promise<unknown> {
    const cancel = new AbortController()
    return new Promise<unknown>((resolve, reject) => {
      let next = 0
      let pending = 0
      let settled = false
      let hedgeTimer: ReturnType<typeof setTimeout> | undefined
      let lastError: OsmError | null = null

      const finish = () => {
        if (pending > 0 || next < ordered.length || settled) return
        settled = true
        const error = lastError ?? new OsmError("unavailable", "Overpass indisponível")
        error.attempts = attempts
        reject(error)
      }

      const launch = () => {
        if (settled || next >= ordered.length) return
        const url = ordered[next++] as string
        pending += 1
        clearTimeout(hedgeTimer)
        if (next < ordered.length) hedgeTimer = setTimeout(launch, OVERPASS_HEDGE_DELAY_MS)
        attemptOverpass(url, body, requestTimeoutMs, cancel.signal).then(
          (value) => {
            pending -= 1
            if (settled) return
            settled = true
            clearTimeout(hedgeTimer)
            unhealthyUntil.delete(url)
            cancel.abort()
            resolve(value)
          },
          (error: unknown) => {
            pending -= 1
            if (settled) return
            const current = error instanceof OsmError ? error : new OsmError("unavailable", "Overpass indisponível")
            attempts.push({ url, code: current.code, status: current.status, ms: Date.now() - started })
            // Erro da própria consulta: outra instância não resolveria. Resposta
            // inválida é problema da instância: segue para a próxima.
            if (current.code === "invalid_request") {
              settled = true
              clearTimeout(hedgeTimer)
              cancel.abort()
              current.attempts = attempts
              reject(current)
              return
            }
            unhealthyUntil.set(url, now() + UNHEALTHY_MS)
            // "timeout" (consulta pesada) é mais útil ao usuário que "busy"; mantém o mais informativo.
            if (!lastError || current.code === "timeout") lastError = current
            launch()
            finish()
          },
        )
      }
      launch()
    })
  }

  async function searchByText(keyword: string, regionText: string, maxResults: number | undefined): Promise<OsmSearchResult> {
    const found = await geocode(regionText)
    if (!found) throw new OsmError("region_not_found", "Região não encontrada")
    const { bbox } = found
    if (bbox.north - bbox.south > MAX_REGION_SPAN_DEGREES || bbox.east - bbox.west > MAX_REGION_SPAN_DEGREES) {
      throw new OsmError("region_too_large", "Região muito ampla")
    }
    const center = { latitude: found.latitude, longitude: found.longitude }
    const json = await runOverpass(buildOverpassQuery(keyword, { kind: "bbox", ...bbox }, maxResults), timeoutMs)
    return {
      ...parseOverpassResponse(json, { center, region: { city: found.city, state: found.state }, maxResults }),
      regionLabel: found.label,
      area: { kind: "bbox", ...bbox },
    }
  }

  return {
    geocode,
    resolveAdmin,
    async search(params) {
      let center: { latitude: number; longitude: number } | undefined
      if (params.center) {
        center = params.center
        const radiusMeters = clampRadius(params.radiusMeters ?? 5_000)
        const area: SearchArea = { kind: "around", ...params.center, radiusMeters }
        const json = await runOverpass(buildOverpassQuery(params.keyword, area, params.limit), timeoutMs)
        return {
          ...parseOverpassResponse(json, { center, radiusMeters, maxResults: params.limit }),
          regionLabel: null,
          area: { kind: "circle", ...params.center, radiusMeters },
        }
      }

      if (params.admin) {
        const admin = params.admin
        const isState = admin.kind === "state"
        const query = buildOverpassQuery(params.keyword, adminArea(admin), params.limit)
        // Estado inteiro: o Overpass pode levar mais de um minuto.
        const json = await runOverpass(query, isState ? Math.max(timeoutMs, 90_000 + OVERPASS_QUEUE_MARGIN_MS) : Math.max(timeoutMs, 40_000 + OVERPASS_QUEUE_MARGIN_MS))
        const areaFound = isRecord(json) && Array.isArray(json.elements) && json.elements.some((e) => isRecord(e) && e.type === "area")
        if (areaFound) {
          const region: RegionContext = isState ? { city: null, state: admin.uf } : { city: admin.name, state: admin.uf }
          const regionLabel = isState ? `${admin.name} (estado)` : `${admin.name} - ${admin.uf}`
          return { ...parseOverpassResponse(json, { region, maxResults: params.limit }), regionLabel, area: null }
        }
        if (isState) throw new OsmError("region_not_found", "Estado não encontrado no OpenStreetMap")
        // Município sem o código IBGE no OSM: cai para a geocodificação pelo nome.
        return searchByText(params.keyword, `${admin.name}, ${admin.uf}`, params.limit)
      }

      if (params.region?.trim()) return searchByText(params.keyword, params.region.trim(), params.limit)
      throw new OsmError("invalid_request", "Informe a região ou o centro da busca")
    },
  }
}
