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
] as const
export const DEFAULT_NOMINATIM_URL = "https://nominatim.openstreetmap.org"
export const OSM_ATTRIBUTION = "© colaboradores do OpenStreetMap (ODbL)"
export const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright"

export const MAX_RADIUS_METERS = 50_000
/** Maior lado aceito para a área de uma região digitada (~130 km). Estados inteiros são recusados. */
export const MAX_REGION_SPAN_DEGREES = 1.2
export const MAX_RESULTS = 100
const OVERPASS_FETCH_LIMIT = 400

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

export function areaFilter(area: SearchArea): string {
  if (area.kind === "admin") return "(area.r)"
  if (area.kind === "around") {
    const radius = Math.round(Math.min(Math.max(area.radiusMeters, 100), MAX_RADIUS_METERS))
    return `(around:${radius},${coord(area.latitude)},${coord(area.longitude)})`
  }
  return `(${coord(area.south)},${coord(area.west)},${coord(area.north)},${coord(area.east)})`
}

/**
 * Consulta Overpass. Desempenho importa: filtros por valor exato usam o índice de
 * tags e a área é aplicada junto; regex no nome NÃO pode ser o primeiro filtro (o
 * Overpass varreria o índice global de nomes). Por isso a busca pelo nome só roda
 * quando o termo não é um nicho do catálogo, e apenas sobre estabelecimentos já
 * restritos à área.
 */
export function buildOverpassQuery(keyword: string, area: SearchArea): string {
  const where = areaFilter(area)
  let header = `[out:json][timeout:25][maxsize:33554432];`
  if (area.kind === "admin") {
    if (!/^(\d{7}|BR-[A-Z]{2})$/.test(area.value)) throw new OsmError("invalid_request", "Região inválida")
    const timeout = area.tag === "ISO3166-2" ? 90 : 40
    // O ".r out ids" devolve a própria área: sem ela, o limite não existe no OSM.
    header = `[out:json][timeout:${timeout}][maxsize:67108864];area["boundary"="administrative"]["${area.tag}"="${area.value}"]->.r;.r out ids;`
  }
  const footer = `out center tags qt ${OVERPASS_FETCH_LIMIT};`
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
}

export type OsmErrorCode =
  | "invalid_request"
  | "region_not_found"
  | "region_too_large"
  | "niche_required"
  | "rate_limited"
  | "timeout"
  | "unavailable"
  | "invalid_response"

export class OsmError extends Error {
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
  options: { center?: { latitude: number; longitude: number } | undefined; region?: RegionContext } = {},
): Omit<OsmSearchResult, "regionLabel"> {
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
    seen.add(parsed.placeId)
    places.push(parsed)
  }
  const center = options.center
  // Mais promissores primeiro; empate decidido pela distância ao centro.
  places.sort((a, b) => b.score.score - a.score.score || (center ? distanceSq(a, center.latitude, center.longitude) - distanceSq(b, center.latitude, center.longitude) : 0))
  return { places: places.slice(0, MAX_RESULTS), total: places.length, discarded }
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
}

export interface OsmClient {
  search(params: OsmSearchParams): Promise<OsmSearchResult>
  geocode(region: string): Promise<GeocodedRegion | null>
}

function requireHttps(url: string, label: string): string {
  const parsed = new URL(url)
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new Error(`${label} deve ser uma URL https`)
  return parsed.toString().replace(/\/$/, "")
}

const GEOCODE_TTL_MS = 24 * 60 * 60 * 1000
const GEOCODE_CACHE_MAX = 500

export function createOsmClient(options: OsmClientOptions): OsmClient {
  const doFetch: FetchLike = options.fetch ?? ((input, init) => fetch(input, init))
  const timeoutMs = options.timeoutMs ?? 30_000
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

  async function request(url: string, init: RequestInit, service: string, requestTimeoutMs = timeoutMs): Promise<unknown> {
    let response: Response
    try {
      response = await doFetch(url, {
        ...init,
        headers: { "User-Agent": options.userAgent, Accept: "application/json", ...(init.headers ?? {}) },
        signal: AbortSignal.timeout(requestTimeoutMs),
        redirect: "error",
      })
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
      throw new OsmError(timedOut ? "timeout" : "unavailable", `${service}: ${error instanceof Error ? error.message : "falha de rede"}`)
    }
    if (!response.ok) {
      const code: OsmErrorCode =
        response.status === 400 ? "invalid_request" : response.status === 429 || response.status === 403 || response.status === 629 ? "rate_limited" : response.status === 504 ? "timeout" : "unavailable"
      throw new OsmError(code, `${service} respondeu ${response.status}`, response.status)
    }
    try {
      return await response.json()
    } catch {
      throw new OsmError("invalid_response", `${service}: resposta não é JSON`, response.status)
    }
  }

  async function geocode(region: string): Promise<GeocodedRegion | null> {
    const key = normalizeTerm(region)
    if (!key) return null
    const hit = cache.get(key)
    if (hit && now() - hit.at < GEOCODE_TTL_MS) return hit.value

    // Serializa as chamadas do processo e respeita 1 requisição/s.
    const run = nominatimQueue.then(async () => {
      const wait = lastNominatim + interval - now()
      if (wait > 0) await sleep(wait)
      lastNominatim = now()
      const params = new URLSearchParams({
        q: region,
        format: "jsonv2",
        limit: "1",
        countrycodes: "br",
        addressdetails: "1",
        featureType: "settlement",
        "accept-language": "pt-BR",
      })
      return parseNominatimResponse(await request(`${nominatimUrl}/search?${params.toString()}`, { method: "GET" }, "Nominatim"))
    })
    nominatimQueue = run.catch(() => undefined)
    const value = await run
    if (cache.size >= GEOCODE_CACHE_MAX) cache.delete(cache.keys().next().value as string)
    cache.set(key, { at: now(), value })
    return value
  }

  async function runOverpass(query: string, requestTimeoutMs: number): Promise<unknown> {
    const body = new URLSearchParams({ data: query }).toString()
    let lastError: OsmError | null = null
    for (const url of overpassUrls) {
      try {
        const json = await request(
          url,
          { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body },
          "Overpass",
          requestTimeoutMs,
        )
        if (isRecord(json) && typeof json.remark === "string" && /timed out|out of memory/i.test(json.remark)) {
          throw new OsmError("timeout", "A busca demorou demais")
        }
        if (!isRecord(json) || !Array.isArray(json.elements)) throw new OsmError("invalid_response", "Resposta inesperada do Overpass")
        return json
      } catch (error) {
        // Instância sobrecarregada ou fora do ar: tenta a próxima. Erros da consulta não.
        if (error instanceof OsmError && (error.code === "invalid_request" || error.code === "invalid_response")) throw error
        lastError = error instanceof OsmError ? error : new OsmError("unavailable", "Overpass indisponível")
      }
    }
    throw lastError ?? new OsmError("unavailable", "Overpass indisponível")
  }

  async function searchByText(keyword: string, regionText: string): Promise<OsmSearchResult> {
    const found = await geocode(regionText)
    if (!found) throw new OsmError("region_not_found", "Região não encontrada")
    const { bbox } = found
    if (bbox.north - bbox.south > MAX_REGION_SPAN_DEGREES || bbox.east - bbox.west > MAX_REGION_SPAN_DEGREES) {
      throw new OsmError("region_too_large", "Região muito ampla")
    }
    const center = { latitude: found.latitude, longitude: found.longitude }
    const json = await runOverpass(buildOverpassQuery(keyword, { kind: "bbox", ...bbox }), timeoutMs)
    return { ...parseOverpassResponse(json, { center, region: { city: found.city, state: found.state } }), regionLabel: found.label }
  }

  return {
    geocode,
    async search(params) {
      let center: { latitude: number; longitude: number } | undefined
      if (params.center) {
        center = params.center
        const area: SearchArea = { kind: "around", ...params.center, radiusMeters: params.radiusMeters ?? 5_000 }
        return { ...parseOverpassResponse(await runOverpass(buildOverpassQuery(params.keyword, area), timeoutMs), { center }), regionLabel: null }
      }

      if (params.admin) {
        const admin = params.admin
        const isState = admin.kind === "state"
        const query = buildOverpassQuery(params.keyword, adminArea(admin))
        // Estado inteiro: o Overpass pode levar mais de um minuto.
        const json = await runOverpass(query, isState ? Math.max(timeoutMs, 100_000) : Math.max(timeoutMs, 50_000))
        const areaFound = isRecord(json) && Array.isArray(json.elements) && json.elements.some((e) => isRecord(e) && e.type === "area")
        if (areaFound) {
          const region: RegionContext = isState ? { city: null, state: admin.uf } : { city: admin.name, state: admin.uf }
          const regionLabel = isState ? `${admin.name} (estado)` : `${admin.name} - ${admin.uf}`
          return { ...parseOverpassResponse(json, { region }), regionLabel }
        }
        if (isState) throw new OsmError("region_not_found", "Estado não encontrado no OpenStreetMap")
        // Município sem o código IBGE no OSM: cai para a geocodificação pelo nome.
        return searchByText(params.keyword, `${admin.name}, ${admin.uf}`)
      }

      if (params.region?.trim()) return searchByText(params.keyword, params.region.trim())
      throw new OsmError("invalid_request", "Informe a região ou o centro da busca")
    },
  }
}
